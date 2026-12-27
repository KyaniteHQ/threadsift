import { defineRule } from "@oxlint/plugins";

import type { Node } from "../shared/react-code.ts";

function subjectOf(test: Node): string | null {
  if (test.type === "LogicalExpression" && test.operator === "||") {
    const left = subjectOf(test.left);

    return left !== null && left === subjectOf(test.right) ? left : null;
  }

  return test.type === "BinaryExpression" &&
    test.operator === "===" &&
    test.left.type === "Identifier" &&
    test.right.type === "Literal" &&
    typeof test.right.value === "string"
    ? test.left.name
    : null;
}

export const noCollapsedUnionRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Refuse a ternary that keeps some members of a union and turns every other one into a default.",
    },
    messages: {
      collapsed:
        "Every value but the named ones becomes one default here, so a state that is added or forgotten disappears without a type error. Switch over the value, map it through a Record of all its members, or parse an open value with a Zod enum.",
    },
  },
  createOnce(context) {
    return {
      ConditionalExpression(node) {
        const name = subjectOf(node.test);
        if (
          name !== null &&
          node.consequent.type === "Identifier" &&
          node.consequent.name === name &&
          node.alternate.type === "Literal" &&
          typeof node.alternate.value === "string"
        ) {
          context.report({ node, messageId: "collapsed" });
        }
      },
    };
  },
});
