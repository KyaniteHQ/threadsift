import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree } from "@oxlint/plugins";

import { definitionOf } from "../shared/bindings.ts";
import { isReference, memberName, textOf, valueOf, withoutCase } from "../shared/values.ts";

const TEXT_MODULE = /(?:^|[/-])text\.ts$/u;
const SENTENCE = /\p{L}\S*\s+\S*\p{L}/u;
const WORD = /^\p{Lu}[\p{Ll}…]+$/u;
const SHOWN = /^(?:innerText|label|name|textContent|title)$/u;
const SEARCH = /^(?:includes|startsWith|endsWith|indexOf|has)$/u;

function isFromTextModule(context: Context, node: ESTree.Node): boolean {
  let at = valueOf(context, node);

  while (at.type === "MemberExpression") at = valueOf(context, at.object);

  if (!isReference(at)) return false;

  const definition = definitionOf(context, at);

  return (
    definition?.type === "ImportBinding" &&
    definition.node.type === "ImportSpecifier" &&
    definition.node.imported.type === "Identifier" &&
    /^[A-Z][A-Z\d_]*$/u.test(definition.node.imported.name) &&
    definition.parent?.type === "ImportDeclaration" &&
    TEXT_MODULE.test(definition.parent.source.value)
  );
}

function shownName(node: ESTree.Node): string | null {
  if (node.type === "ChainExpression") return shownName(node.expression);

  if (node.type === "MemberExpression") return memberName(node);

  return node.type === "Identifier" ? node.name : null;
}

function isShownText(context: Context, node: ESTree.Node, beside: ESTree.Node | null): boolean {
  const compared = withoutCase(node);

  if (isFromTextModule(context, compared)) return true;

  const text = textOf(context, compared);

  if (text === null) return false;

  return (
    SENTENCE.test(text) ||
    (beside !== null && SHOWN.test(shownName(withoutCase(beside)) ?? "") && WORD.test(text))
  );
}

function isNothing(node: ESTree.Node): boolean {
  return (
    (node.type === "Literal" && node.value === null) ||
    (node.type === "Identifier" && node.name === "undefined")
  );
}

export const noTextComparisonRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description: "No decision rests on an interface text, which a person can type or reword.",
    },
    messages: {
      compared:
        "This decides by comparing a value with a name or text that people read. A person can type the same words, and a reworded text breaks the check. Compare a field that states the fact, such as a kind, a flag or an id.",
    },
  },
  createOnce(context) {
    return {
      BinaryExpression(node) {
        const { left, right, operator } = node;

        if (
          /^[!=]==?$/u.test(operator) &&
          !isNothing(left) &&
          !isNothing(right) &&
          (isShownText(context, left, right) || isShownText(context, right, left))
        ) {
          context.report({ node, messageId: "compared" });
        }
      },
      SwitchCase(node) {
        if (node.test !== null && isShownText(context, node.test, null)) {
          context.report({ node, messageId: "compared" });
        }
      },
      CallExpression(node) {
        const { callee, arguments: args } = node;

        if (callee.type !== "MemberExpression" || !SEARCH.test(memberName(callee) ?? "")) return;

        if (args.some((argument) => isShownText(context, argument, callee.object))) {
          context.report({ node, messageId: "compared" });
        }
      },
    };
  },
});
