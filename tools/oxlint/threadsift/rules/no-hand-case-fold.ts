import { defineRule } from "@oxlint/plugins";
import type { ESTree } from "@oxlint/plugins";

const CASE_CHANGES = new Set([
  "toLowerCase",
  "toUpperCase",
  "toLocaleLowerCase",
  "toLocaleUpperCase",
]);

function methodOf(node: ESTree.Node): string | null {
  return node.type === "CallExpression" &&
    node.callee.type === "MemberExpression" &&
    !node.callee.computed &&
    node.callee.property.type === "Identifier"
    ? node.callee.property.name
    : null;
}

function normalizesBefore(node: ESTree.Node): boolean {
  if (node.type !== "CallExpression" || node.callee.type !== "MemberExpression") return false;

  return methodOf(node) === "normalize" || normalizesBefore(node.callee.object);
}

export const noHandCaseFoldRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Refuse a letter-case change in one chain with normalize(), which is a comparison key made by hand: lower case is not case folding.",
    },
    messages: {
      key: 'Lower case is not case folding: "Straße" and "STRASSE", and "İstanbul" and "Istanbul", get different keys. Compare names through catalogKey (src/core/contract/catalog-key.ts), and other text through caseFold (src/core/contract/case-folding.ts).',
    },
  },
  createOnce(context) {
    return {
      CallExpression(node) {
        if (CASE_CHANGES.has(methodOf(node) ?? "") && normalizesBefore(node)) {
          context.report({ node, messageId: "key" });
        }
      },
    };
  },
});
