import { defineRule } from "@oxlint/plugins";

import { memberName, nodesIn } from "../shared/node-walk.ts";
import type { Node } from "../shared/node-walk.ts";

function isStorageWrite(node: Node): boolean {
  return (
    node.type === "CallExpression" &&
    memberName(node.callee) === "setItem" &&
    node.callee.type === "MemberExpression" &&
    node.callee.object.type === "Identifier" &&
    node.callee.object.name === "localStorage"
  );
}

export const followedStorageRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Require the module that writes a localStorage key to hold its listener for the storage event: another tab changes the same key, and this tab keeps showing the old value.",
    },
    messages: {
      unfollowed:
        'Other tabs write this localStorage key too, and this module has no listener for the storage event, so an open tab keeps the old value. Export a function here that listens for "storage" and use it where the value is shown, or keep the value in sessionStorage.',
    },
    schema: [],
  },
  createOnce(context) {
    return {
      Program(program) {
        const nodes = [...nodesIn(program)];

        if (nodes.some((node) => node.type === "Literal" && node.value === "storage")) return;

        for (const node of nodes.filter((each) => isStorageWrite(each))) {
          context.report({ node, messageId: "unfollowed" });
        }
      },
    };
  },
});
