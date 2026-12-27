import { defineRule } from "@oxlint/plugins";

import { calledMember, memberName, nodesIn } from "../shared/tree-walk.ts";

export const typedStorageRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Refuse a write to the browser's storage with a literal object: the browser accepts any keys, so an address can be stored without its agent token.",
    },
    messages: {
      literal:
        "storage.set accepts any object, so nothing checks which values belong together. Store through a function whose parameter has the type of the change, as write(change: StoredChange) in extension/lib/credentials.ts, which keeps an address and its agent token together.",
    },
  },
  createOnce(context) {
    return {
      CallExpression(node) {
        const [change] = node.arguments;

        if (
          calledMember(node) === "set" &&
          change?.type === "ObjectExpression" &&
          nodesIn(node.callee).some((each) => memberName(each) === "storage")
        ) {
          context.report({ node, messageId: "literal" });
        }
      },
    };
  },
});
