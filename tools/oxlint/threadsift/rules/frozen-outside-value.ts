import { defineRule } from "@oxlint/plugins";

import { nodesIn } from "../shared/node-walk.ts";
import type { Node } from "../shared/node-walk.ts";

const OUTSIDE = new Set(["location", "history", "localStorage", "sessionStorage"]);

function readsOutside(node: Node): boolean {
  return [...nodesIn(node)].some((each) => each.type === "Identifier" && OUTSIDE.has(each.name));
}

export const frozenOutsideValueRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Refuse a state without a setter whose value comes from the address or the browser storage: it keeps the value of the first render for good.",
    },
    messages: {
      frozen:
        "This keeps what the address or the storage said at the first render, and nothing can change it, so an old result stays on the screen. Keep the setter and clear the value when it no longer applies, or read the address through useRoute.",
    },
    schema: [],
  },
  createOnce(context) {
    return {
      VariableDeclarator({ id, init }) {
        if (
          id.type === "ArrayPattern" &&
          id.elements.length === 1 &&
          init?.type === "CallExpression" &&
          init.callee.type === "Identifier" &&
          init.callee.name === "useState" &&
          readsOutside(init)
        ) {
          context.report({ node: init, messageId: "frozen" });
        }
      },
    };
  },
});
