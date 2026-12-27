import { defineRule } from "@oxlint/plugins";
import type { ESTree } from "@oxlint/plugins";

const READERS = new Set(["get", "getItem", "header", "param", "query"]);

function propertyOf(node: ESTree.Node): string | null {
  return node.type === "MemberExpression" && !node.computed && node.property.type === "Identifier"
    ? node.property.name
    : null;
}

function isTextRead(node: ESTree.Node | undefined): boolean {
  if (node?.type === "LogicalExpression") return isTextRead(node.left);

  return node?.type === "CallExpression" && READERS.has(propertyOf(node.callee) ?? "");
}

export const canonicalNumberRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Refuse z.coerce and Number() on text from a request, an address or storage: both read 0x10, 1e3, +16, spaces and the empty text as numbers.",
    },
    messages: {
      coerce:
        "z.coerce reads 0x10, 1e3, +16, spaces and the empty text as numbers, so one record gets several addresses. Parse an id or a cursor with CanonicalNumberTextSchema (src/core/contract/canonical-number.ts). For other digits check the text with a regex first, then transform it.",
      bare: "Number() reads null, the empty text, 0x10, 1e3 and spaces as numbers. Parse this text with CanonicalNumberTextSchema (src/core/contract/canonical-number.ts), or check that it holds only digits first.",
    },
  },
  createOnce(context) {
    return {
      MemberExpression(node) {
        if (
          propertyOf(node) === "coerce" &&
          node.object.type === "Identifier" &&
          node.object.name === "z"
        ) {
          context.report({ node, messageId: "coerce" });
        }
      },
      CallExpression(node) {
        if (
          node.callee.type === "Identifier" &&
          node.callee.name === "Number" &&
          isTextRead(node.arguments[0])
        ) {
          context.report({ node, messageId: "bare" });
        }
      },
    };
  },
});
