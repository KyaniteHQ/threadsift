import { defineRule } from "@oxlint/plugins";

import { calleeName, functionAround, nodesIn } from "../shared/react-code.ts";

const TRAVERSALS = new Set(["back", "forward", "go", "traverseTo"]);

export const traversalMarksItselfRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description: "Require a function that goes back in history to mark the traversal as pending.",
    },
    messages: {
      twice:
        "The browser goes back later, so a second call before the popstate event reads the old address and goes back twice. Keep the pending traversal in a ref, and return while it is set.",
    },
  },
  createOnce(context) {
    return {
      CallExpression(node) {
        if (!TRAVERSALS.has(calleeName(node) ?? "") || node.callee.type !== "MemberExpression") {
          return;
        }
        const { object } = node.callee;
        const owner = object.type === "MemberExpression" ? object.property : object;
        const around = functionAround(node);
        if (
          owner.type !== "Identifier" ||
          !["history", "navigation"].includes(owner.name) ||
          around === null
        ) {
          return;
        }
        const marks = nodesIn(context, around).some(
          (each) =>
            each.type === "AssignmentExpression" &&
            each.left.type === "MemberExpression" &&
            each.left.property.type === "Identifier" &&
            each.left.property.name === "current",
        );
        if (!marks) context.report({ node, messageId: "twice" });
      },
    };
  },
});
