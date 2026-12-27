import { defineRule } from "@oxlint/plugins";

import type { Node } from "../shared/react-code.ts";

function isScroll(side: Node): boolean {
  return (
    side.type === "MemberExpression" &&
    !side.computed &&
    side.property.type === "Identifier" &&
    /^scroll(?:Top|Left|X|Y)$/u.test(side.property.name)
  );
}

function isEdge(side: Node): boolean {
  return side.type === "Literal" && side.value === 0;
}

export const noExactScrollRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description: "Refuse to conclude from an equal scroll position that nothing moved.",
    },
    messages: {
      exact:
        "The browser clamps and rounds a scroll position, so it rarely equals the number held from before. Compare within a tolerance, after clamping the held number to the range that can scroll.",
    },
  },
  createOnce(context) {
    return {
      BinaryExpression(node) {
        const { left, right, operator } = node;
        if (
          operator === "===" &&
          ((isScroll(left) && !isEdge(right)) || (isScroll(right) && !isEdge(left)))
        ) {
          context.report({ node, messageId: "exact" });
        }
      },
    };
  },
});
