import { Visitor } from "vite";
import type { ESTree } from "vite";

import { lineOf } from "./restated-lists.ts";
import type { SourceFile } from "./restated-lists.ts";

interface StateWrite {
  readonly path: string;
  readonly place: string;
  readonly move: string;
  readonly columns: ReadonlyArray<string>;
}

type Constants = ReadonlyMap<string, ESTree.Node>;

const STATES = new Set(["state", "status", "phase"]);

function constantsOf({ program }: SourceFile): Constants {
  const found = new Map<string, ESTree.Node>();

  new Visitor({
    VariableDeclaration(node) {
      if (node.kind !== "const") return;

      for (const { id, init } of node.declarations) {
        if (id.type === "Identifier" && init !== null) found.set(id.name, init);
      }
    },
  }).visit(program);

  return found;
}

function objectOf(node: ESTree.Node | undefined, constants: Constants): ESTree.Node | null {
  if (node === undefined) return null;
  if (
    node.type === "TSAsExpression" ||
    node.type === "TSSatisfiesExpression" ||
    node.type === "ParenthesizedExpression"
  ) {
    return objectOf(node.expression, constants);
  }
  if (node.type !== "Identifier") return node;

  const settled = constants.get(node.name);

  return settled?.type === "Identifier" ? null : objectOf(settled, constants);
}

function entriesOf(
  written: ESTree.Node | null,
  file: SourceFile,
  constants: Constants,
): ReadonlyArray<readonly [column: string, value: string]> {
  if (written?.type !== "ObjectExpression") return [];

  return written.properties.flatMap((property) => {
    if (property.type === "SpreadElement") {
      const spread = objectOf(property.argument, constants);
      const name = file.text.slice(property.start, property.end);

      return spread?.type === "ObjectExpression"
        ? entriesOf(spread, file, constants)
        : [[name, ""] as const];
    }

    const { key, value } = property;
    const settled = objectOf(value, constants) ?? value;

    return key.type === "Identifier"
      ? [[key.name, file.text.slice(settled.start, settled.end)] as const]
      : [];
  });
}

function stateWritesOf(file: SourceFile): ReadonlyArray<StateWrite> {
  const constants = constantsOf(file);
  const writes: Array<StateWrite> = [];

  new Visitor({
    CallExpression({ callee, arguments: [written] }) {
      if (callee.type !== "MemberExpression" || callee.property.type !== "Identifier") return;
      if (callee.property.name !== "set" || callee.object.type !== "CallExpression") return;

      const { callee: opened, arguments: tables } = callee.object;

      if (opened.type !== "MemberExpression" || opened.property.type !== "Identifier") return;
      if (opened.property.name !== "update") return;

      const entries = entriesOf(objectOf(written, constants), file, constants);
      const state = entries.find(([column]) => STATES.has(column));
      const [table] = tables;

      if (state === undefined || table === undefined) return;

      writes.push({
        path: file.path,
        place: lineOf(file, opened.property.start),
        move: file.text.slice(table.start, table.end) + " to " + state[1],
        columns: entries.map(([column]) => column).toSorted(),
      });
    },
  }).visit(file.program);

  return writes;
}

export function unevenStateWrites(sources: ReadonlyArray<SourceFile>): ReadonlyArray<string> {
  const moves = Map.groupBy(
    sources.flatMap((source) => stateWritesOf(source)),
    ({ move }) => move,
  );

  if (moves.size === 0) throw new Error("No write of a state was found, so none was compared");

  return [...moves].flatMap(([move, writes]) =>
    writes.flatMap((write) => {
      const fuller = writes.find(
        ({ path, columns }) =>
          path !== write.path && columns.some((column) => !write.columns.includes(column)),
      );

      if (fuller === undefined) return [];

      const missing = fuller.columns.filter((column) => !write.columns.includes(column));

      return [
        `${write.place}: this write moves ${move} without ${missing.join(", ")}, which ${fuller.place} sets for the same move. Let one module make this move, and call it from both places`,
      ];
    }),
  );
}
