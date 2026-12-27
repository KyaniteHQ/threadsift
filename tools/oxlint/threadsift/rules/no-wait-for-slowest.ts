import { defineRule } from "@oxlint/plugins";

import { calleeName } from "../shared/react-code.ts";

const TOGETHER_MAX = 2;

export const noWaitForSlowestRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description: "Refuse a screen that waits for many reads at once.",
    },
    messages: {
      slowest:
        "The screen stays empty until the slowest of these {{count}} reads has answered. Start each read on its own and show each part when its own answer arrives.",
    },
  },
  createOnce(context) {
    return {
      CallExpression(node) {
        const [reads] = node.arguments;

        if (
          calleeName(node) === "all" &&
          node.callee.type === "MemberExpression" &&
          node.callee.object.type === "Identifier" &&
          node.callee.object.name === "Promise" &&
          reads?.type === "ArrayExpression" &&
          reads.elements.length > TOGETHER_MAX
        ) {
          context.report({
            node,
            messageId: "slowest",
            data: { count: String(reads.elements.length) },
          });
        }
      },
    };
  },
});
