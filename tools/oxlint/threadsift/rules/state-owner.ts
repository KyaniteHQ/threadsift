import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree } from "@oxlint/plugins";

import { definitionOf, repositoryPath } from "../shared/bindings.ts";
import { layout, resolveSpecifier } from "../shared/core-layout.ts";

const WRITES = new Set(["insert", "update", "delete"]);

function keyOf(member: ESTree.MemberExpression): string | null {
  const { property, computed } = member;

  if (!computed && property.type === "Identifier") return property.name;
  if (property.type === "Literal") return String(property.value);
  return null;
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

export const stateOwnerRule = defineRule({
  meta: {
    type: "problem",
    docs: { description: "Keep direct lifecycle writes in the module that checks the transition." },
    messages: { owner: "Write {{table}} through {{owner}} so the transition guard runs." },
  },
  createOnce(context) {
    return {
      CallExpression(node) {
        const { callee, arguments: args } = node;
        const [first] = args;
        if (
          callee.type !== "MemberExpression" ||
          !WRITES.has(keyOf(callee) ?? "") ||
          first === undefined ||
          first.type === "SpreadElement"
        ) {
          return;
        }
        const table = tableOf(context, first);
        if (table === null) return;
        const entry = layout.stateOwners[table.name];
        if (
          entry === undefined ||
          (table.source !== entry.declaration && table.source !== "src/core/kernel/schema.ts")
        ) {
          return;
        }
        if (repositoryPath(context.filename) !== entry.owner) {
          context.report({
            node,
            messageId: "owner",
            data: { table: table.name, owner: entry.owner },
          });
        }
      },
    };
  },
});
