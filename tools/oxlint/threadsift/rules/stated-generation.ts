import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { defineRule } from "@oxlint/plugins";
import type { ESTree } from "@oxlint/plugins";

import { REPOSITORY_ROOT } from "../shared/bindings.ts";

const CORE = join(REPOSITORY_ROOT, "src/core");
const TABLE = /^export const (?<name>\w+) = sqliteTable\(/gmu;
const JOINS = new Set(["fullJoin", "innerJoin", "leftJoin", "rightJoin"]);
const OWNER = "items";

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

const VERSIONED: ReadonlySet<string> = new Set(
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

function joinsByItemAlone(condition: ESTree.Node | undefined, table: string): boolean {
  if (condition?.type !== "CallExpression" || condition.callee.type !== "Identifier") return false;

  const [one, other] = condition.arguments;

  return (
    condition.callee.name === "eq" &&
    ((isColumn(one, table, "itemId") && isColumn(other, OWNER, "id")) ||
      (isColumn(other, table, "itemId") && isColumn(one, OWNER, "id")))
  );
}

export const statedGenerationRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Refuse a join of a table that carries a generation to items by the Item id alone.",
    },
    messages: {
      unstated:
        '{{table}} carries the generation of the text it was made from, and a Restore can bring back a row that is ahead of its Item. Join it with a condition that states which rows it wants, such as digestOn("current") or digestOn("stored") (src/core/digest-state/digest-stored.ts).',
    },
  },
  createOnce(context) {
    return {
      CallExpression(node) {
        const { callee } = node;
        const [table, condition] = node.arguments;

        if (
          callee.type === "MemberExpression" &&
          callee.property.type === "Identifier" &&
          JOINS.has(callee.property.name) &&
          table?.type === "Identifier" &&
          VERSIONED.has(table.name) &&
          joinsByItemAlone(condition, table.name)
        ) {
          context.report({ node: table, messageId: "unstated", data: { table: table.name } });
        }
      },
    };
  },
});
