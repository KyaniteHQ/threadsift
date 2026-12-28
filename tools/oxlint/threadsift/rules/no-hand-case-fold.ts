import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree } from "@oxlint/plugins";

import { bare, isReference, memberName, valueOf, withoutCase } from "../shared/values.ts";

const NORMALIZES: ReadonlySet<string> = new Set(["normalize"]);
const CASE_CHANGES: ReadonlySet<string> = new Set([
  "toLowerCase",
  "toUpperCase",
  "toLocaleLowerCase",
  "toLocaleUpperCase",
]);

const GIVEN_NAME = /^(?:name|topic|tag|label|(?:topic|item|author)Name)$/u;
const SQL_CASE_NEXT = /\b(?:lower|upper)\(\s*$/iu;

function isGivenName(node: ESTree.Node): boolean {
  const at = bare(node);

  if (isReference(at)) return GIVEN_NAME.test(at.name);

  return at.type === "MemberExpression" && GIVEN_NAME.test(memberName(at) ?? "");
}

function changesCaseOfName(node: ESTree.CallExpression): boolean {
  return (
    node.callee.type === "MemberExpression" &&
    CASE_CHANGES.has(memberName(node.callee) ?? "") &&
    isGivenName(withoutCase(node))
  );
}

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
        "Refuse a letter-case change of a name that a person gave, or of a text that also goes through normalize(): both are a comparison key made by hand, and lower case is not case folding.",
    },
    messages: {
      key: 'Lower case is not case folding: "Straße" and "STRASSE", and "İstanbul" and "Istanbul", get different keys. Compare names through catalogKey (src/core/contract/catalog-key.ts), and other text through caseFold (src/core/contract/case-folding.ts).',
    },
  },
  createOnce(context) {
    return {
      CallExpression(node) {
        if (
          changesCaseOfName(node) ||
          calls(context, node, NORMALIZES, CASE_CHANGES) ||
          calls(context, node, CASE_CHANGES, NORMALIZES)
        ) {
          context.report({ node, messageId: "key" });
        }
      },
      TaggedTemplateExpression({ quasi }) {
        for (const [at, expression] of quasi.expressions.entries()) {
          if (SQL_CASE_NEXT.test(quasi.quasis[at]?.value.raw ?? "") && isGivenName(expression)) {
            context.report({ node: expression, messageId: "key" });
          }
        }
      },
    };
  },
});
