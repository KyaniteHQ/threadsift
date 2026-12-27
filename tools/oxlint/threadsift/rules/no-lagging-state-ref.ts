import { defineRule } from "@oxlint/plugins";

import {
  calleeName,
  functionAround,
  isFunction,
  names,
  nodesIn,
  statesOf,
} from "../shared/react-code.ts";

export const noLaggingStateRefRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Refuse to compute the next state from a ref that follows the state after a render.",
    },
    messages: {
      lags: "useLatest takes over {{value}} after the render, so between the write and that render this reads the old one and writes it back. Keep the ref beside the state and change both in one write, or pass set{{value}} a function.",
    },
  },
  createOnce(context) {
    return {
      CallExpression(node) {
        if (node.callee.type !== "Identifier" || node.callee.name !== "useLatest") return;
        const [held] = node.arguments;
        const owner = functionAround(node);
        if (
          held?.type !== "Identifier" ||
          owner === null ||
          node.parent?.type !== "VariableDeclarator" ||
          node.parent.id.type !== "Identifier"
        ) {
          return;
        }
        const ref = node.parent.id.name;
        const state = statesOf(context, owner).find(({ value }) => value === held.name);
        if (state === undefined) return;
        const stale = nodesIn(context, owner)
          .filter((each) => isFunction(each) && each !== owner)
          .some(
            (each) =>
              names(context, each, ref) &&
              nodesIn(context, each, { nested: false }).some(
                (call) => call.type === "CallExpression" && calleeName(call) === state.set,
              ),
          );
        if (stale) context.report({ node, messageId: "lags", data: { value: held.name } });
      },
    };
  },
});
