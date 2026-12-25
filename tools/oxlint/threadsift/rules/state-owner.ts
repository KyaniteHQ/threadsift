import { defineRule } from "@oxlint/plugins";
import type { Context, Definition, ESTree } from "@oxlint/plugins";

import { definitionOf, repositoryPath } from "../shared/bindings.ts";
import {
  layout,
  moduleOf,
  ownsTable,
  readsTable,
  resolveSpecifier,
} from "../shared/core-layout.ts";

const TABLES_ROOT = "src/core/schema/";

const WRITES = new Set(["insert", "update", "delete"]);

const DATABASE_NAME = "db";

const DATABASE_TYPE = "Database";

const RAW_WRITE = /^\s*(?:insert\s+(?:or\s+\w+\s+)?into|replace\s+into|update|delete\s+from)\b/iu;

const RAW_WRITE_AFTER_WITH =
  /^\s*with\b[\s\S]*\b(?:insert\s+(?:or\s+\w+\s+)?into|replace\s+into|update\s+\S+\s+set|delete\s+from)\b/iu;

const HOLE = "?";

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

function constantOf(context: Context, expression: ESTree.Expression): ESTree.Expression | null {
  if (expression.type !== "Identifier") return expression;
  const definition = definitionOf(context, expression);
  const { node, parent } = definition ?? {};
  return node?.type === "VariableDeclarator" &&
    parent?.type === "VariableDeclaration" &&
    parent.kind === "const"
    ? node.init
    : null;
}

function rawText(expression: ESTree.Expression): string {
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
  if (receiver.type === "MemberExpression") return keyOf(receiver) === DATABASE_NAME;
  if (receiver.type !== "Identifier") return false;
  if (receiver.name === DATABASE_NAME) return true;
  if (isTypedDatabase(definitionOf(context, receiver), receiver.name)) return true;
  const held = constantOf(context, receiver);
  return held?.type === "MemberExpression" && keyOf(held) === DATABASE_NAME;
}

function isListedHere(context: Context): boolean {
  return layout.unnamedTableWrites.includes(repositoryPath(context.filename));
}

function checkReader(
  context: Context,
  node: ESTree.Node,
  { from, name }: Readonly<{ from: ESTree.StringLiteral | null; name: ESTree.ModuleExportName }>,
): void {
  const path = repositoryPath(context.filename);
  const module = moduleOf(path);
  const source = from === null ? null : resolveSpecifier(path, from.value);
  if (module === null || name.type !== "Identifier") return;
  if (source?.startsWith(TABLES_ROOT) !== true || readsTable(name.name, module)) return;
  const owners = (layout.tableOwners[name.name] ?? []).join(", ");
  context.report({ node, messageId: "reader", data: { module, table: name.name, owners } });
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
      reader:
        "{{module}} does not own {{table}}, and tableReaders in tools/core-layout.json does not list it as a reader. Call a read of its owner ({{owners}}). List a new reader only when a single statement must join the table.",
      raw: "Nothing checks the owner of a table that raw SQL writes. Use db.insert, db.update or db.delete, or list this module in unnamedTableWrites in tools/core-layout.json.",
    },
  },
  createOnce(context) {
    return {
      ImportDeclaration(node) {
        for (const specifier of node.specifiers) {
          if (specifier.type === "ImportSpecifier") {
            checkReader(context, specifier, { from: node.source, name: specifier.imported });
          }
        }
      },
      ExportNamedDeclaration(node) {
        for (const specifier of node.specifiers) {
          checkReader(context, specifier, { from: node.source, name: specifier.local });
        }
      },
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
        const method = keyOf(callee) ?? "";
        if (RAW_RUNNERS.has(method) && writesRaw(rawText(constantOf(context, first) ?? first))) {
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
          if (isDatabase(context, callee.object) && !isListedHere(context)) {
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
