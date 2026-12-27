import { defineRule } from "@oxlint/plugins";

import { calleeName, functionAround, names, nodesIn } from "../shared/react-code.ts";

export const deferredComparedRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description: "Require a deferred value to be compared with the value it follows.",
    },
    messages: {
      lags: "The deferred value lags behind the field, so a press right after an edit acts on the old text. Compare it with the live value and hold the action back until both are equal.",
    },
  },
  createOnce(context) {
    return {
      CallExpression(node) {
        if (calleeName(node) !== "useDeferredValue") return;
        const [live] = node.arguments;
        const owner = functionAround(node);
        if (
          live?.type !== "Identifier" ||
          owner === null ||
          node.parent?.type !== "VariableDeclarator"
        ) {
          return;
        }
        const late = nodesIn(context, node.parent.id).flatMap((each) =>
          each.type === "Identifier" ? [each.name] : [],
        );
        const compared = nodesIn(context, owner).some(
          (each) =>
            each.type === "BinaryExpression" &&
            ["===", "!=="].includes(each.operator) &&
            (
              [
                [each.left, each.right],
                [each.right, each.left],
              ] as const
            ).some(
              ([one, other]) =>
                names(context, one, live.name) && late.some((name) => names(context, other, name)),
            ),
        );
        if (!compared) context.report({ node, messageId: "lags" });
      },
    };
  },
});
