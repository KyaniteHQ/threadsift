import { defineRule } from "@oxlint/plugins";

import type { Node } from "../shared/react-code.ts";
import { calleeName, functionAround, names, nodesIn, variableOf } from "../shared/react-code.ts";

const BELOW = new Set(["<", "<="]);
const ABOVE = new Set([">", ">=", "==="]);

function bounds(node: Node, name: string, operators: ReadonlySet<string>): boolean {
  return (
    node.type === "BinaryExpression" &&
    operators.has(node.operator) &&
    node.left.type === "Identifier" &&
    node.left.name === name
  );
}

export const ageHasAFloorRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description: "Refuse to compare an age with an upper bound only.",
    },
    messages: {
      future:
        "{{age}} is negative for a time in the future, from a clock that differs or a date that was given, and a negative age passes this test. Test the lower bound too, or take Math.max(0, ...).",
    },
  },
  createOnce(context) {
    return {
      BinaryExpression(node) {
        if (!BELOW.has(node.operator) || node.left.type !== "Identifier") return;

        const { name } = node.left;
        const definition = variableOf(context, node.left)?.defs[0]?.node;
        const init = definition?.type === "VariableDeclarator" ? definition.init : null;

        if (init === null || calleeName(init) === "max" || !names(context, init, "now")) return;

        let whole: Node = node;

        while (whole.parent?.type === "LogicalExpression") whole = whole.parent;

        const owner = functionAround(node);
        const refusesFuture =
          owner !== null &&
          nodesIn(context, owner).some(
            (each) =>
              bounds(each, name, BELOW) &&
              each.type === "BinaryExpression" &&
              each.right.type === "Literal" &&
              each.right.value === 0,
          );

        if (!refusesFuture && !nodesIn(context, whole).some((each) => bounds(each, name, ABOVE))) {
          context.report({ node, messageId: "future", data: { age: name } });
        }
      },
    };
  },
});
