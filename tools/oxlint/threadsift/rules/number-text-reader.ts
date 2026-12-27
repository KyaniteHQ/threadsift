import { defineRule } from "@oxlint/plugins";
import type { ESTree } from "@oxlint/plugins";

const DIGITS_ONLY = /^\^?(?:\[[0-9-]+\]|\\d|[0-9]|\{[0-9,]+\}|[*+?|()]|\(\?:)+\$?$/u;

function chainHasDigitsRegex(expression: ESTree.Expression | ESTree.Super): boolean {
  if (expression.type !== "CallExpression" || expression.callee.type !== "MemberExpression") {
    return false;
  }

  const { object, property } = expression.callee;
  const [pattern] = expression.arguments;

  return (
    (property.type === "Identifier" &&
      property.name === "regex" &&
      pattern?.type === "Literal" &&
      "regex" in pattern &&
      DIGITS_ONLY.test(pattern.regex.pattern)) ||
    chainHasDigitsRegex(object)
  );
}

export const numberTextReaderRule = defineRule({
  meta: {
    type: "problem",
    docs: { description: "Refuse a Zod schema that reads a number from text by its own pattern." },
    messages: {
      own: "Read a number from text with CanonicalNumberTextSchema (src/core/contract/canonical-number.ts). A pattern of its own accepts other numbers than the rest of the app, so an address that one part makes is refused by another.",
    },
  },
  createOnce(context) {
    return {
      CallExpression(node) {
        const { callee, arguments: args } = node;
        const [change] = args;

        if (
          callee.type === "MemberExpression" &&
          callee.property.type === "Identifier" &&
          callee.property.name === "transform" &&
          change?.type === "Identifier" &&
          change.name === "Number" &&
          chainHasDigitsRegex(callee.object)
        ) {
          context.report({ node, messageId: "own" });
        }
      },
    };
  },
});
