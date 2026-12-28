import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree } from "@oxlint/plugins";

import { memberName, valueOf } from "../shared/values.ts";

const NORMALIZES: ReadonlySet<string> = new Set(["normalize"]);
const CASE_CHANGES: ReadonlySet<string> = new Set([
  "toLowerCase",
  "toUpperCase",
  "toLocaleLowerCase",
  "toLocaleUpperCase",
]);

function calls(
  context: Context,
  node: ESTree.CallExpression,
  first: ReadonlySet<string>,
  later: ReadonlySet<string>,
): boolean {
  if (node.callee.type !== "MemberExpression" || !later.has(memberName(node.callee) ?? "")) {
    return false;
  }

  let at = valueOf(context, node.callee.object);

  while (at.type === "CallExpression" && at.callee.type === "MemberExpression") {
    if (first.has(memberName(at.callee) ?? "")) return true;

    at = valueOf(context, at.callee.object);
  }

  return false;
}

export const noHandCaseFoldRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Refuse a letter-case change of a text that also goes through normalize(), which is a comparison key made by hand: lower case is not case folding.",
    },
    messages: {
      key: 'Lower case is not case folding: "Straße" and "STRASSE", and "İstanbul" and "Istanbul", get different keys. Compare names through catalogKey (src/core/contract/catalog-key.ts), and other text through caseFold (src/core/contract/case-folding.ts).',
    },
  },
  createOnce(context) {
    return {
      CallExpression(node) {
        if (
          calls(context, node, NORMALIZES, CASE_CHANGES) ||
          calls(context, node, CASE_CHANGES, NORMALIZES)
        ) {
          context.report({ node, messageId: "key" });
        }
      },
    };
  },
});
