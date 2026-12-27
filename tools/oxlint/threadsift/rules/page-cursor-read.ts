import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree } from "@oxlint/plugins";

const PAGE_ARGUMENTS = 3;

function isListCall(node: ESTree.Expression | null): boolean {
  const call = node?.type === "AwaitExpression" ? node.argument : node;

  return (
    call?.type === "CallExpression" &&
    call.callee.type === "MemberExpression" &&
    call.callee.property.type === "Identifier" &&
    call.callee.property.name === "list" &&
    call.arguments.length === PAGE_ARGUMENTS
  );
}

function readsCursor(context: Context, declarator: ESTree.VariableDeclarator): boolean {
  if (declarator.id.type === "ObjectPattern") {
    return declarator.id.properties.some(
      (property) =>
        property.type === "RestElement" ||
        (property.key.type === "Identifier" && property.key.name === "cursor"),
    );
  }

  const [page] = context.sourceCode.getDeclaredVariables(declarator);

  return (
    page?.references.some(({ identifier }) => {
      const { parent } = identifier;

      if (parent.type === "VariableDeclarator") return parent.id !== identifier;
      if (parent.type !== "MemberExpression") return true;

      return parent.property.type === "Identifier" && parent.property.name === "cursor";
    }) === true
  );
}

export const pageCursorReadRule = defineRule({
  meta: {
    type: "problem",
    docs: { description: "Refuse a page of a file listing whose cursor is never read." },
    messages: {
      dropped:
        "Read the cursor of this page. R2 may answer an empty page that still has a cursor, so an empty page is not the end of the list. Go on until cursor is null, or use a walk of src/core/stored-files/file-pages.ts.",
    },
  },
  createOnce(context) {
    return {
      VariableDeclarator(node) {
        if (isListCall(node.init) && !readsCursor(context, node)) {
          context.report({ node, messageId: "dropped" });
        }
      },
    };
  },
});
