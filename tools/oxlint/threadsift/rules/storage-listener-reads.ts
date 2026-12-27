import { defineRule } from "@oxlint/plugins";
import type { Context } from "@oxlint/plugins";

import type { Node } from "../shared/react-code.ts";
import {
  calleeName,
  functionAround,
  functionOf,
  globalPathOf,
  isEffect,
  listenerOf,
  literalOf,
  nodesIn,
  reached,
} from "../shared/react-code.ts";

const SETTER = /^(?:set[A-Z]|dispatch$)/u;

function callsOf(context: Context, nodes: ReadonlyArray<Node>) {
  return nodes.flatMap((node) =>
    node.type === "CallExpression" ? [{ node, path: globalPathOf(context, node.callee) }] : [],
  );
}

function isConstant(context: Context, node: Node | undefined): boolean {
  return (
    literalOf(context, node) !== undefined ||
    (node?.type === "Identifier" && /^[A-Z\d_]+$/u.test(node.name))
  );
}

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
        const listener = listenerOf(context, node, ["storage"]);
        const effect = functionAround(node);

        if (listener === null || effect?.parent?.type !== "CallExpression") return;
        if (!isEffect(effect.parent)) return;

        const heard = functionOf(context, listener);
        const calls = heard === null ? [] : callsOf(context, reached(context, [heard]));
        const rereads = new Set(calls.map(({ path }) => path));
        const own = callsOf(context, nodesIn(context, effect, { nested: false })).some(
          ({ node: call, path }) =>
            path === globalPathOf(context, listener) ||
            /(?:^|\.)getItem$/u.test(path) ||
            (rereads.has(path) &&
              calleeName(call) !== "removeEventListener" &&
              !(SETTER.test(path) && isConstant(context, call.arguments[0]))),
        );

        if (!own) context.report({ node, messageId: "missed" });
      },
    };
  },
});
