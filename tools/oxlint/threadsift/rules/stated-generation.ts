import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree } from "@oxlint/plugins";

import { REPOSITORY_ROOT } from "../shared/bindings.ts";
import { isReference, memberName, valueOf } from "../shared/values.ts";

const CORE = join(REPOSITORY_ROOT, "src/core");
const TABLE = /^export const (?<name>\w+) = sqliteTable\(/gmu;
const JOINS = new Set(["fullJoin", "innerJoin", "leftJoin", "rightJoin"]);
const OWNER = "items";
const ONLY_EXISTS = /\bexists \(\s*select 1 from # where #?$/iu;

function tablesIn(source: string): ReadonlyArray<string> {
  const starts = [...source.matchAll(TABLE)];

  return starts.flatMap(({ index, groups }, at) => {
    const body = source.slice(index, starts[at + 1]?.index);
    const name = groups?.["name"];

    return name !== undefined && /^\s+generation: /mu.test(body) && /^\s+itemId: /mu.test(body)
      ? [name]
      : [];
  });
}

export const VERSIONED: ReadonlySet<string> = new Set(
  readdirSync(CORE, { recursive: true, encoding: "utf8" })
    .filter((file) => /(?:tables|schema)\.ts$/u.test(file))
    .flatMap((file) => tablesIn(readFileSync(join(CORE, file), "utf8"))),
);

function isColumn(node: ESTree.Node | undefined, table: string, column: string): boolean {
  return (
    node?.type === "MemberExpression" &&
    node.object.type === "Identifier" &&
    node.object.name === table &&
    node.property.type === "Identifier" &&
    node.property.name === column
  );
}

function conditionsIn(context: Context, condition: ESTree.Node): ReadonlyArray<ESTree.Node> {
  const at = valueOf(context, condition);

  return at.type === "CallExpression" && isReference(at.callee) && at.callee.name === "and"
    ? at.arguments.flatMap((each) => conditionsIn(context, each))
    : [at];
}

interface Pair {
  readonly table: string;
  readonly node: ESTree.Node;
}

function pairOf(one: ESTree.Node, other: ESTree.Node): Pair | null {
  for (const [own, owner] of [
    [one, other],
    [other, one],
  ] as const) {
    if (own.type !== "MemberExpression" || !isReference(own.object)) continue;

    const { name } = own.object;

    if (VERSIONED.has(name) && isColumn(own, name, "itemId") && isColumn(owner, OWNER, "id")) {
      return { table: name, node: own };
    }
  }

  return null;
}

function statesGeneration(context: Context, node: ESTree.Node, table: string): boolean {
  return new RegExp(String.raw`\b${table}\.generation\b`, "u").test(
    context.sourceCode.getText(node),
  );
}

function pairsIn({ expressions, quasis }: ESTree.TemplateLiteral): ReadonlyArray<Pair> {
  return expressions.flatMap((one, at) => {
    const other = expressions[at + 1];
    const between = quasis[at + 1]?.value.raw ?? "";
    const start = quasis
      .slice(0, at + 1)
      .map(({ value }) => value.raw)
      .join("#");
    const pair =
      other !== undefined && /^\s*=\s*$/u.test(between) && !ONLY_EXISTS.test(start)
        ? pairOf(one, other)
        : null;

    return pair === null ? [] : [pair];
  });
}

function versionedByItemAlone(context: Context, condition: ESTree.Node): string | null {
  const conditions = conditionsIn(context, condition);

  for (const each of conditions) {
    if (each.type !== "CallExpression" || !isReference(each.callee)) continue;

    const [one, other] = each.callee.name === "eq" ? each.arguments : [];
    const pair = one === undefined || other === undefined ? null : pairOf(one, other);

    if (pair === null) continue;

    return conditions.some((beside) => statesGeneration(context, beside, pair.table))
      ? null
      : pair.table;
  }

  return null;
}

export const statedGenerationRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Refuse to match a table that carries a generation to items by the Item id alone, in a join or in sql.",
    },
    messages: {
      unstated:
        '{{table}} carries the generation of the text it was made from, and a Restore can bring back a row that is ahead of its Item. Join it with a condition that states which rows it wants, such as digestOn("current") or digestOn("stored") (src/core/digest-state/digest-stored.ts).',
    },
  },
  createOnce(context) {
    return {
      TaggedTemplateExpression({ quasi }) {
        for (const { table, node } of pairsIn(quasi)) {
          if (!statesGeneration(context, quasi, table)) {
            context.report({ node, messageId: "unstated", data: { table } });
          }
        }
      },
      CallExpression(node) {
        const { callee } = node;
        const [joined, condition] = node.arguments;

        if (callee.type !== "MemberExpression" || !JOINS.has(memberName(callee) ?? "")) return;
        if (joined === undefined || condition === undefined) return;

        const table = versionedByItemAlone(context, condition);

        if (table !== null) {
          context.report({ node: joined, messageId: "unstated", data: { table } });
        }
      },
    };
  },
});
