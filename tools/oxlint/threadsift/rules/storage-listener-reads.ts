import { defineRule } from "@oxlint/plugins";

import {
  calleeName,
  callsIn,
  functionAround,
  functionOf,
  isEffect,
  nodesIn,
} from "../shared/react-code.ts";

export const storageListenerReadsRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Require an effect that listens for storage changes to read the storage once as well.",
    },
    messages: {
      missed:
        "A change made between the first render and this subscription fires no event here. Read the storage once in the effect after subscribing, or subscribe through useSyncExternalStore.",
    },
  },
  createOnce(context) {
    return {
      CallExpression(node) {
        const [event, listener] = node.arguments;
        if (
          calleeName(node) !== "addEventListener" ||
          event?.type !== "Literal" ||
          event.value !== "storage"
        ) {
          return;
        }
        const effect = functionAround(node);
        if (effect?.parent?.type !== "CallExpression" || !isEffect(effect.parent)) return;
        const heard = functionOf(context, listener);
        const reads = new Set(heard === null ? [] : callsIn(context, heard));
        if (listener?.type === "Identifier") reads.add(listener.name);
        const own = nodesIn(context, effect, { nested: false }).some(
          (each) =>
            each.type === "CallExpression" &&
            each.callee.type === "Identifier" &&
            reads.has(each.callee.name),
        );
        if (!own) context.report({ node, messageId: "missed" });
      },
    };
  },
});
