import { defineRule } from "@oxlint/plugins";
import type { ESTree } from "@oxlint/plugins";

import { calleeName } from "../shared/react-code.ts";

function presentField({ arguments: [test] }: ESTree.CallExpression): string | null {
  if (test?.type !== "ArrowFunctionExpression" || test.body.type !== "BinaryExpression") {
    return null;
  }

  const { left, operator } = test.body;

  if (operator !== "!==") return null;

  if (left.type === "Identifier") return left.name;

  return left.type === "MemberExpression" && left.property.type === "Identifier"
    ? left.property.name
    : null;
}

export const noSilentFirstRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description: "Refuse to take the first of several without saying what happens to the others.",
    },
    messages: {
      first:
        "This takes the first of several and drops the rest without a word. Handle every one of them.",
    },
  },
  createOnce(context) {
    return {
      MemberExpression(node) {
        const { object, property } = node;
        if (object.type !== "CallExpression") return;
        const name = calleeName(object) ?? "";
        const identity =
          node.computed &&
          property.type === "Literal" &&
          property.value === 0 &&
          /(?:Ids|Keys)$/u.test(name);
        if (
          identity ||
          (!node.computed &&
            property.type === "Identifier" &&
            name === "find" &&
            presentField(object) === property.name)
        ) {
          context.report({ node, messageId: "first" });
        }
      },
    };
  },
});
