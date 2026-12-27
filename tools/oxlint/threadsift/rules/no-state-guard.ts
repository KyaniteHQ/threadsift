import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree } from "@oxlint/plugins";

import type { Node } from "../shared/react-code.ts";
import {
  calleeName,
  exits,
  functionAround,
  functionOf,
  isBooleanState,
  literalOf,
  mentions,
  nodesIn,
  pathOf,
  reached,
  spreadOut,
  stateHeldAround,
} from "../shared/react-code.ts";

const LATER = new Set(["catch", "finally", "then"]);

function holds(outer: Node | null | undefined, inner: Node): boolean {
  return !!outer && outer.range[0] <= inner.range[0] && inner.range[1] <= outer.range[1];
}

function answersLater(context: Context, node: Node): boolean {
  return (
    node.type === "AwaitExpression" ||
    (node.type === "UnaryExpression" && node.operator === "void") ||
    (node.type === "CallExpression" &&
      (LATER.has(calleeName(node) ?? "") || functionOf(context, node.callee)?.async === true))
  );
}

export const noStateGuardRule = defineRule({
  meta: {
    type: "problem",
    docs: { description: "Refuse a state variable as the guard of a task that is running." },
    messages: {
      late: "{{value}} changes at the next render, so a second press in the same frame passes this check. Hold the running task in a ref that is set before the first await, or run the task through useGuard (web/src/base/use-form.ts).",
    },
  },
  createOnce(context) {
    return {
      CallExpression(node: ESTree.CallExpression) {
        const run = functionAround(node);
        const raises = literalOf(context, node.arguments[0]) === true;
        const name = calleeName(node);

        if (!raises || run === null || name === null) return;

        const state = stateHeldAround(context, run).find(
          (each) => each.set === name && isBooleanState(each),
        );
        const own = nodesIn(context, run, { nested: false });

        if (state === undefined || !own.some((each) => answersLater(context, each))) return;

        const tests = own.flatMap((each) => {
          if (each.type === "IfStatement") {
            const guards =
              each.range[0] < node.range[0] &&
              (exits(each.consequent) || holds(each.consequent, node));

            return guards || holds(each.alternate, node) ? [each.test] : [];
          }

          return (each.type === "LogicalExpression" && holds(each.right, node)) ||
            (each.type === "ConditionalExpression" && !holds(each.test, node) && holds(each, node))
            ? [each.type === "LogicalExpression" ? each.left : each.test]
            : [];
        });
        const presses = nodesIn(context, functionAround(state.declaration) ?? run).flatMap((each) =>
          each.type === "JSXExpressionContainer" &&
          each.parent?.type === "JSXAttribute" &&
          each.expression.type === "ConditionalExpression" &&
          reached(context, [each.expression.consequent, each.expression.alternate]).includes(node)
            ? [each.expression.test]
            : [],
        );
        const held = tests.some((test) =>
          spreadOut(context, test).some((each) =>
            (pathOf(context, each) ?? "").endsWith(".current"),
          ),
        );
        const guard = [...tests, ...presses].find((test) => mentions(context, test, state.value));

        if (guard !== undefined && !held) {
          context.report({ node: guard, messageId: "late", data: { value: state.value } });
        }
      },
    };
  },
});
