import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree } from "@oxlint/plugins";

import { definitionOf, repositoryPath } from "../shared/bindings.ts";
import { layout, ownsTable, resolveSpecifier } from "../shared/core-layout.ts";

const TABLES_ROOT = "src/core/schema/";

const WRITES = new Set(["insert", "update", "delete"]);

const DATABASE_NAME = "db";

const RAW_WRITE = /^\s*(?:insert\s+(?:or\s+\w+\s+)?into|replace\s+into|update|delete\s+from)\b/iu;

const RAW_RUNNERS = new Set(["all", "exec", "get", "prepare", "raw", "run", "values"]);

function keyOf(member: ESTree.MemberExpression): string | null {
  const { property, computed } = member;

  if (!computed && property.type === "Identifier") return property.name;
  if (property.type === "Literal") return String(property.value);
  return null;
}

function declaresTable({ type, ...init }: ESTree.Expression): boolean {
  return (
    type === "CallExpression" &&
    "callee" in init &&
    init.callee.type === "Identifier" &&
    init.callee.name === "sqliteTable"
  );
}

function tableOf(
  context: Context,
  expression: ESTree.Expression,
  member: string | null = null,
  seen = new Set<ESTree.Node>(),
): { name: string; source: string } | null {
  if (seen.has(expression)) return null;
  seen.add(expression);
  if (expression.type === "MemberExpression" && member === null) {
    const key = keyOf(expression);
    return key === null || expression.object.type === "Super"
      ? null
      : tableOf(context, expression.object, key, seen);
  }
  if (expression.type !== "Identifier") return null;
  const definition = definitionOf(context, expression);
  if (definition === null) return null;
  const { node, parent } = definition;
  if (
    node.type === "VariableDeclarator" &&
    node.id.type === "Identifier" &&
    node.init !== null &&
    parent?.type === "VariableDeclaration" &&
    parent.kind === "const"
  ) {
    if (declaresTable(node.init)) {
      return { name: node.id.name, source: repositoryPath(context.filename) };
    }
    return tableOf(context, node.init, member, seen);
  }
  if (parent?.type !== "ImportDeclaration") return null;
  const source = resolveSpecifier(repositoryPath(context.filename), parent.source.value);
  if (source === null) return null;
  if (node.type === "ImportSpecifier" && member === null && node.imported.type === "Identifier") {
    return { name: node.imported.name, source };
  }
  if (node.type === "ImportNamespaceSpecifier" && member !== null) {
    return { name: member, source };
  }
  return null;
}

function openingText(expression: ESTree.Expression): string {
  if (expression.type === "TemplateLiteral") return expression.quasis[0]?.value.raw ?? "";

  return expression.type === "Literal" && typeof expression.value === "string"
    ? expression.value
    : "";
}

function isDatabase(receiver: ESTree.Expression | ESTree.Super): boolean {
  return receiver.type === "Identifier"
    ? receiver.name === DATABASE_NAME
    : receiver.type === "MemberExpression" && keyOf(receiver) === DATABASE_NAME;
}

function isListedHere(context: Context): boolean {
  return layout.unnamedTableWrites.includes(repositoryPath(context.filename));
}

export const stateOwnerRule = defineRule({
  meta: {
    type: "problem",
    docs: { description: "Keep the writes of a table in the module that owns it." },
    messages: {
      owner:
        "Only {{owners}} may write {{table}} (tableOwners in tools/core-layout.json). Call a function of its owner, or add one there.",
      unnamed:
        "This write names no table that tableOwners lists, so nothing checks its owner. Name the table, or list this module in unnamedTableWrites in tools/core-layout.json.",
      raw: "Nothing checks the owner of a table that raw SQL writes. Use db.insert, db.update or db.delete, or list this module in unnamedTableWrites in tools/core-layout.json.",
    },
  },
  createOnce(context) {
    return {
      TaggedTemplateExpression(node) {
        if (RAW_WRITE.test(openingText(node.quasi)) && !isListedHere(context)) {
          context.report({ node, messageId: "raw" });
        }
      },
      CallExpression(node) {
        const { callee, arguments: args } = node;
        const [first] = args;
        if (
          callee.type !== "MemberExpression" ||
          first === undefined ||
          first.type === "SpreadElement"
        ) {
          return;
        }
        const method = keyOf(callee) ?? "";
        if (RAW_RUNNERS.has(method) && RAW_WRITE.test(openingText(first))) {
          if (!isListedHere(context)) context.report({ node, messageId: "raw" });
          return;
        }
        if (!WRITES.has(method)) return;
        const table = tableOf(context, first);
        const owners =
          table?.source.startsWith(TABLES_ROOT) === true
            ? layout.tableOwners[table.name]
            : undefined;
        if (table === null || owners === undefined) {
          if (isDatabase(callee.object) && !isListedHere(context)) {
            context.report({ node, messageId: "unnamed" });
          }
          return;
        }
        if (!ownsTable(owners, repositoryPath(context.filename))) {
          context.report({
            node,
            messageId: "owner",
            data: { table: table.name, owners: owners.join(", ") },
          });
        }
      },
    };
  },
});
