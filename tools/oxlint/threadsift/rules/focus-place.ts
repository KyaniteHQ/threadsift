import { defineRule } from "@oxlint/plugins";
import type { ESTree } from "@oxlint/plugins";

import { isFunction } from "../shared/jsx.ts";

const SEARCH = /^(?:find|findIndex|findLast|findLastIndex|some|filter|indexOf|includes)$/u;

function isFocused(node: ESTree.Node): boolean {
  return (
    node.type === "MemberExpression" &&
    node.property.type === "Identifier" &&
    node.property.name === "activeElement"
  );
}

function comparesWithFocused(test: ESTree.Node): boolean {
  if (!isFunction(test) || test.body?.type !== "BinaryExpression") return false;

  const { operator, left, right } = test.body;

  return operator === "===" && (isFocused(left) || isFocused(right));
}

export const focusPlaceRule = defineRule({
  meta: {
    type: "problem",
    docs: { description: "The place of the focus in a list counts every control of a row." },
    messages: {
      place:
        "This finds a row only when one exact element has the focus, so from another control in the row it finds none and -1 moves to the wrong end. Ask which row contains document.activeElement, with contains() or closest().",
    },
  },
  createOnce(context) {
    return {
      CallExpression(node) {
        const { callee } = node;
        const [test] = node.arguments;

        if (
          callee.type === "MemberExpression" &&
          callee.property.type === "Identifier" &&
          SEARCH.test(callee.property.name) &&
          test !== undefined &&
          (isFocused(test) || comparesWithFocused(test))
        ) {
          context.report({ node, messageId: "place" });
        }
      },
    };
  },
});
