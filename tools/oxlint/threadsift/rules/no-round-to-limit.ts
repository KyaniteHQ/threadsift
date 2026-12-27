import { defineRule } from "@oxlint/plugins";

import { calleeName, nodesIn } from "../shared/react-code.ts";

export const noRoundToLimitRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description: "Refuse to round a share up into the value that means complete.",
    },
    messages: {
      early:
        "Rounding turns every share just under the end into {{limit}}, so something unfinished counts as complete. Decide the end by its own test and cap the rounded value one step below.",
    },
  },
  createOnce(context) {
    return {
      CallExpression(node) {
        if (
          calleeName(node) !== "min" ||
          node.callee.type !== "MemberExpression" ||
          node.callee.object.type !== "Identifier" ||
          node.callee.object.name !== "Math"
        ) {
          return;
        }
        const limit = node.arguments.find(
          (each) => each.type === "Identifier" && each.name.endsWith("_MAX"),
        );
        const rounds = node.arguments.some((each) =>
          nodesIn(context, each).some((inner) => calleeName(inner) === "round"),
        );
        if (limit?.type === "Identifier" && rounds) {
          context.report({ node, messageId: "early", data: { limit: limit.name } });
        }
      },
    };
  },
});
