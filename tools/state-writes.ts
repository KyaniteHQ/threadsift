import { Visitor } from "vite";
import type { ESTree } from "vite";

import { lineOf } from "./source-scope.ts";
import type { SourceFile } from "./source-scope.ts";

interface StateWrite {
  readonly path: string;
  readonly place: string;
  readonly move: string;
  readonly columns: ReadonlyArray<string>;
  readonly named: ReadonlySet<string>;
  readonly literal: boolean;
}

const STATE = /(?:state|status|phase)$/iu;
const LITERAL = /^["'`\d]/u;

function entriesOf(
  written: ESTree.Node | undefined,
  file: SourceFile,
): ReadonlyArray<readonly [column: string, value: string]> {
  const row = written === undefined ? null : file.sourceOf(written);

  if (row?.type !== "ObjectExpression") return [];

  return row.properties.flatMap((property) => {
    if (property.type === "SpreadElement") {
      const spread = file.sourceOf(property.argument);

      return spread.type === "ObjectExpression"
        ? entriesOf(spread, file)
        : [[file.text.slice(property.start, property.end), ""] as const];
    }

    const { key } = property;
    const value = file.sourceOf(property.value);

    return key.type === "Identifier"
      ? [[key.name, file.text.slice(value.start, value.end)] as const]
      : [];
  });
}

function namedRowsOf(written: ESTree.Node | undefined): ReadonlySet<string> {
  const rows =
    written?.type === "ObjectExpression"
      ? written.properties.flatMap((property) =>
          property.type === "SpreadElement" ? [property.argument] : [],
        )
      : [written];

  return new Set(rows.flatMap((row) => (row?.type === "Identifier" ? [row.name] : [])));
}

function isSameMove(write: StateWrite, other: StateWrite): boolean {
  const sharesRow =
    write.path === other.path && [...write.named].some((name) => other.named.has(name));

  return !sharesRow && (write.path !== other.path || write.literal);
}

function stateWritesOf(file: SourceFile): ReadonlyArray<StateWrite> {
  const writes: Array<StateWrite> = [];

  new Visitor({
    CallExpression({ callee, arguments: [written] }) {
      if (callee.type !== "MemberExpression" || callee.property.type !== "Identifier") return;
      if (callee.property.name !== "set" || callee.object.type !== "CallExpression") return;

      const { callee: opened, arguments: tables } = callee.object;

      if (opened.type !== "MemberExpression" || opened.property.type !== "Identifier") return;
      if (opened.property.name !== "update") return;

      const row = new Map(entriesOf(written, file));
      const state = [...row].find(([column]) => STATE.test(column));
      const [table] = tables;

      if (state === undefined || table === undefined) return;

      writes.push({
        path: file.path,
        place: lineOf(file, opened.property.start),
        move: file.text.slice(table.start, table.end) + " to " + state[1],
        columns: [...row.keys()].toSorted(),
        named: namedRowsOf(written),
        literal: LITERAL.test(state[1]),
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
        (other) =>
          isSameMove(write, other) &&
          other.columns.some((column) => !write.columns.includes(column)),
      );

      if (fuller === undefined) return [];

      const missing = fuller.columns.filter((column) => !write.columns.includes(column));

      return [
        `${write.place}: this write moves ${move} without ${missing.join(", ")}, which ${fuller.place} sets for the same move. Let one module make this move, and call it from both places`,
      ];
    }),
  );
}
