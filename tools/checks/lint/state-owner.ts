import { posix } from "node:path";

import { defineRule } from "@oxlint/plugins";
import type { Context, Definition, ESTree } from "@oxlint/plugins";

import { repositoryPath } from "../../repository.ts";
import { ownsTable, tableOwners, unnamedTableWrites } from "../tables.ts";
import { definitionOf, memberName, valueOf } from "./syntax.ts";

const TABLES_ROOT = "src/core/schema/";

const WRITES = new Set(["insert", "update", "delete"]);

const DATABASE_NAME = "db";

const DATABASE_TYPE = "Database";

const RAW_WRITE = /^\s*(?:insert\s+(?:or\s+\w+\s+)?into|replace\s+into|update|delete\s+from)\b/iu;

const RAW_WRITE_AFTER_WITH =
  /^\s*with\b[\s\S]*\b(?:insert\s+(?:or\s+\w+\s+)?into|replace\s+into|update\s+\S+\s+set|delete\s+from)\b/iu;

const HOLE = "?";

const RAW_RUNNERS = new Set(["all", "exec", "get", "prepare", "raw", "run", "values"]);

function importedFrom(
  context: Context,
  node: ESTree.Node,
): Readonly<{ source: string; name: string | null }> | null {
  const { node: specifier, parent } =
    (node.type === "Identifier" ? definitionOf(context, node) : null) ?? {};

  if (parent?.type !== "ImportDeclaration" || !parent.source.value.startsWith(".")) return null;

  const folder = posix.dirname(repositoryPath(context.filename));
  const source = posix.join(folder, parent.source.value);

  return specifier?.type === "ImportSpecifier" && specifier.imported.type === "Identifier"
    ? { source, name: specifier.imported.name }
    : { source, name: null };
}

function ownersOf(context: Context, expression: ESTree.Node) {
  const at = valueOf(context, expression);
  const from = importedFrom(
    context,
    at.type === "MemberExpression" ? valueOf(context, at.object) : at,
  );
  const table = at.type === "MemberExpression" ? memberName(at) : (from?.name ?? null);
  const isWhole = (at.type === "MemberExpression") === (from?.name === null);
  const owners = table === null || !isWhole ? undefined : tableOwners[table];

  return owners === undefined || from?.source.startsWith(TABLES_ROOT) !== true
    ? null
    : { table, owners };
}

function rawText(expression: ESTree.Node): string {
  if (expression.type === "TemplateLiteral") {
    return expression.quasis.map(({ value }) => value.raw).join(HOLE);
  }
  return expression.type === "Literal" && typeof expression.value === "string"
    ? expression.value
    : "";
}

function writesRaw(text: string): boolean {
  return RAW_WRITE.test(text) || RAW_WRITE_AFTER_WITH.test(text);
}

function isDatabaseType(type: ESTree.TSType | undefined): boolean {
  if (type?.type === "TSIndexedAccessType") {
    const { indexType } = type;
    return (
      indexType.type === "TSLiteralType" &&
      indexType.literal.type === "Literal" &&
      indexType.literal.value === DATABASE_NAME
    );
  }
  if (type?.type !== "TSTypeReference" || type.typeName.type !== "Identifier") return false;
  return type.typeName.name === "Readonly"
    ? isDatabaseType(type.typeArguments?.params[0])
    : type.typeName.name === DATABASE_TYPE;
}

function bindsDatabase(pattern: ESTree.Node, name: string): boolean {
  if (pattern.type === "Identifier") {
    return pattern.name === name && isDatabaseType(pattern.typeAnnotation?.typeAnnotation);
  }
  return (
    pattern.type === "ObjectPattern" &&
    pattern.properties.some(
      (property) =>
        property.type === "Property" &&
        property.key.type === "Identifier" &&
        property.key.name === DATABASE_NAME &&
        property.value.type === "Identifier" &&
        property.value.name === name,
    )
  );
}

function isTypedDatabase(definition: Definition | null, name: string): boolean {
  if (definition === null) return false;
  const { node } = definition;
  if (node.type === "VariableDeclarator") return bindsDatabase(node.id, name);
  if (!("params" in node) || !Array.isArray(node.params)) return false;
  const parameters: ReadonlyArray<ESTree.Node> = node.params;
  return parameters.some((parameter) => bindsDatabase(parameter, name));
}

function isDatabase(context: Context, receiver: ESTree.Expression | ESTree.Super): boolean {
  if (receiver.type === "MemberExpression") return memberName(receiver) === DATABASE_NAME;
  if (receiver.type !== "Identifier") return false;
  if (receiver.name === DATABASE_NAME) return true;
  if (isTypedDatabase(definitionOf(context, receiver), receiver.name)) return true;
  const held = valueOf(context, receiver);
  return held.type === "MemberExpression" && memberName(held) === DATABASE_NAME;
}

function isListedHere(context: Context): boolean {
  return unnamedTableWrites.includes(repositoryPath(context.filename));
}

export const stateOwnerRule = defineRule({
  meta: {
    type: "problem",
    docs: { description: "Keep the writes of a table in the module that owns it." },
    messages: {
      owner:
        "Only {{owners}} may write {{table}} (tableOwners in tools/checks/table-owners.json). Call a function of its owner, or add one there.",
      closed: "No module may write {{table}}: its feature is gone, and a migration will drop it.",
      unnamed:
        "This write names no table that tableOwners lists, so nothing checks its owner. Name the table, or list this module in unnamedTableWrites in tools/checks/table-owners.json.",
      raw: "Nothing checks the owner of a table that raw SQL writes. Use db.insert, db.update or db.delete, or list this module in unnamedTableWrites in tools/checks/table-owners.json.",
    },
  },
  createOnce(context) {
    return {
      TaggedTemplateExpression(node) {
        if (writesRaw(rawText(node.quasi)) && !isListedHere(context)) {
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
        const method = memberName(callee) ?? "";
        if (RAW_RUNNERS.has(method) && writesRaw(rawText(valueOf(context, first)))) {
          if (!isListedHere(context)) context.report({ node, messageId: "raw" });
          return;
        }
        if (!WRITES.has(method)) return;
        const found = ownersOf(context, first);
        if (found === null) {
          if (isDatabase(context, callee.object) && !isListedHere(context)) {
            context.report({ node, messageId: "unnamed" });
          }
          return;
        }
        const { table, owners } = found;
        if (!ownsTable(owners, repositoryPath(context.filename))) {
          context.report({
            node,
            messageId: owners.length === 0 ? "closed" : "owner",
            data: { table, owners: owners.join(", ") },
          });
        }
      },
    };
  },
});
