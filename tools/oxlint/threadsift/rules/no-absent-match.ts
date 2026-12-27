import { defineRule } from "@oxlint/plugins";

import { variableOf } from "../shared/react-code.ts";

export const noAbsentMatchRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description: "Refuse an identity check that passes when there is nothing to compare with.",
    },
    messages: {
      absent:
        "With no record this answers that the two are the same. Return three outcomes, such as match, other and unknown, so that the caller decides what a missing record means.",
    },
  },
  createOnce(context) {
    return {
      LogicalExpression(node) {
        const { left, right } = node;
        if (
          node.operator !== "||" ||
          left.type !== "BinaryExpression" ||
          right.type !== "BinaryExpression" ||
          left.operator !== "===" ||
          right.operator !== "==="
        ) {
          return;
        }
        const missing =
          (left.right.type === "Literal" && left.right.value === null) ||
          (left.right.type === "Identifier" && left.right.name === "undefined");
        if (
          !missing ||
          left.left.type !== "Identifier" ||
          !(
            node.parent.type === "ReturnStatement" || node.parent.type === "ArrowFunctionExpression"
          )
        ) {
          return;
        }
        const { name } = left.left;
        if (
          ![right.left, right.right].some(
            (side) => side.type === "Identifier" && side.name === name,
          )
        ) {
          return;
        }
        const definition = variableOf(context, left.left)?.defs[0]?.node;
        if (
          definition?.type === "VariableDeclarator" &&
          definition.init?.type === "CallExpression"
        ) {
          context.report({ node, messageId: "absent" });
        }
      },
    };
  },
});
