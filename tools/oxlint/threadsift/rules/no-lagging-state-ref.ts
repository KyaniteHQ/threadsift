import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree } from "@oxlint/plugins";

import type { Node } from "../shared/react-code.ts";
import {
  calleeName,
  functionAround,
  functionOf,
  isEffect,
  isFunction,
  nodesIn,
  pathOf,
  spreadOut,
  statesOf,
} from "../shared/react-code.ts";

function flowsInto(context: Context, value: Node): ReadonlyArray<Node> {
  return spreadOut(context, value).flatMap((node) => {
    const helper = node.type === "CallExpression" ? functionOf(context, node.callee) : null;

    return helper === null ? [node] : nodesIn(context, helper).concat(node);
  });
}

export const noLaggingStateRefRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Refuse to compute the next state from a ref that follows the state after a render.",
    },
    messages: {
      lags: "This ref takes over {{value}} after the render, so between the write and that render the next value is computed from the old one and writes it back. Keep the ref beside the state and change both in one write, or pass {{set}} a function.",
    },
  },
  createOnce(context) {
    const check = (node: Node, ref: string, value: string, owner: Node): void => {
      const state = statesOf(context, owner).find((each) => each.value === value);

      if (state === undefined) return;

      const held = ref + ".current";
      const stale = nodesIn(context, owner)
        .filter((each) => isFunction(each) && each !== owner)
        .some((run) => {
          const own = nodesIn(context, run, { nested: false });
          const follows = own.some(
            (each) => each.type === "AssignmentExpression" && pathOf(context, each.left) === held,
          );

          return (
            !follows &&
            own.some((call) => {
              const next = call.type === "CallExpression" ? call.arguments[0] : undefined;

              return (
                calleeName(call) === state.set &&
                next !== undefined &&
                functionOf(context, next) === null &&
                flowsInto(context, next).some((each) => pathOf(context, each) === held)
              );
            })
          );
        });

      if (stale) context.report({ node, messageId: "lags", data: { value, set: state.set } });
    };

    return {
      AssignmentExpression(node: ESTree.AssignmentExpression) {
        const { left, right } = node;
        const around = functionAround(node);
        const inEffect = around?.parent?.type === "CallExpression" && isEffect(around.parent);
        const owner = inEffect ? functionAround(around) : around;

        if (
          owner !== null &&
          right.type === "Identifier" &&
          left.type === "MemberExpression" &&
          left.object.type === "Identifier" &&
          left.property.type === "Identifier" &&
          left.property.name === "current"
        ) {
          check(node, left.object.name, right.name, owner);
        }
      },
      CallExpression(node) {
        const [held] = node.arguments;
        const owner = functionAround(node);

        if (
          calleeName(node) === "useLatest" &&
          held?.type === "Identifier" &&
          owner !== null &&
          node.parent?.type === "VariableDeclarator" &&
          node.parent.id.type === "Identifier"
        ) {
          check(node, node.parent.id.name, held.name, owner);
        }
      },
    };
  },
});
