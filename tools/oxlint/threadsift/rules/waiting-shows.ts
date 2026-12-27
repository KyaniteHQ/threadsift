import { defineRule } from "@oxlint/plugins";

import type { Node } from "../shared/react-code.ts";
import { functionAround, nameOfFunction } from "../shared/react-code.ts";

function isNull(side: Node): boolean {
  return side.type === "Literal" && side.value === null;
}

function waits(test: Node): boolean {
  const flag = test.type === "UnaryExpression" ? test.argument : test;
  const name = flag.type === "MemberExpression" ? flag.property : flag;

  return name.type === "Identifier" && /^(?:ready|loaded|loading|waiting)$/iu.test(name.name);
}

export const waitingShowsRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description: "Refuse a component that draws nothing while it waits.",
    },
    messages: {
      blank:
        "This draws nothing while it waits, so a slow answer leaves an empty page. Draw the frame of the screen with a loading state.",
    },
  },
  createOnce(context) {
    return {
      ConditionalExpression(node) {
        if (
          waits(node.test) &&
          node.parent.type === "ReturnStatement" &&
          (isNull(node.consequent) || isNull(node.alternate))
        ) {
          context.report({ node, messageId: "blank" });
        }
      },
      IfStatement(node) {
        const owner = functionAround(node);
        const component = owner !== null && /^[A-Z]/u.test(nameOfFunction(owner) ?? "");
        if (
          component &&
          waits(node.test) &&
          node.consequent.type === "ReturnStatement" &&
          node.consequent.argument !== null &&
          isNull(node.consequent.argument)
        ) {
          context.report({ node, messageId: "blank" });
        }
      },
    };
  },
});
