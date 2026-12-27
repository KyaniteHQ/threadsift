import { defineRule } from "@oxlint/plugins";
import type { Context } from "@oxlint/plugins";

import type { Node } from "../shared/react-code.ts";
import {
  attributesOf,
  calleeName,
  exits,
  functionAround,
  functionOf,
  globalPathOf,
  isBooleanState,
  literalOf,
  mentions,
  names,
  nodesIn,
  plain,
  stateHeldAround,
  valueOf,
} from "../shared/react-code.ts";

const COMPARES = new Set(["===", "!==", "==", "!=", "<", "<=", ">", ">="]);
const LEAVES = /^location(?:\.(?:assign|href|replace))?$/u;
const RESTS = new Set<unknown>([false, null, ""]);

function isTruth(context: Context, node: Node): boolean {
  const value = valueOf(context, node);

  return (
    (value.type === "BinaryExpression" && COMPARES.has(value.operator)) ||
    (value.type === "UnaryExpression" && value.operator === "!") ||
    calleeName(value) === "Boolean"
  );
}

function armsWith(context: Context, node: Node): Node | null {
  if (node.type !== "CallExpression") return null;

  const [first, uses] = node.arguments;

  if (calleeName(node) === "useAfter") return first ?? null;

  const effect = calleeName(node) === "useEffect" ? functionOf(context, first) : null;
  const [only, ...more] = uses?.type === "ArrayExpression" ? uses.elements : [];
  const waits =
    effect !== null && nodesIn(context, effect).some((each) => calleeName(each) === "setTimeout");

  return waits && only && more.length === 0 ? only : null;
}

function isLocked(context: Context, owner: Node, value: string): boolean {
  return nodesIn(context, owner).some((node) => {
    if (node.type === "IfStatement") {
      return (
        functionAround(node)?.parent?.type !== "CallExpression" &&
        exits(node.consequent) &&
        plain(node.test).type !== "UnaryExpression" &&
        functionAround(node) !== owner &&
        mentions(context, node.test, value)
      );
    }

    if (node.type === "JSXOpeningElement") {
      const lock = attributesOf(context, node).given.get("disabled");

      return !!lock && mentions(context, lock, value);
    }

    return (
      (node.type === "AssignmentExpression" && LEAVES.test(globalPathOf(context, node.left))) ||
      (node.type === "CallExpression" && LEAVES.test(globalPathOf(context, node.callee)))
    );
  });
}

export const timerNamesEventRule = defineRule({
  meta: {
    type: "problem",
    docs: { description: "Refuse a timer armed by a flag that a repeated event leaves unchanged." },
    messages: {
      repeat:
        "A second event leaves this value as it is, so the timer of the first one runs on and ends the second too early. Arm the timer with a value that each event changes, such as a count of presses.",
    },
  },
  createOnce(context) {
    return {
      CallExpression(node) {
        const armed = armsWith(context, node);
        const owner = functionAround(node);

        if (armed === null || owner === null) return;

        const armedBy = stateHeldAround(context, node).filter(({ value }) =>
          mentions(context, armed, value),
        );
        const state = armedBy.find(
          (each) =>
            !each.reduces &&
            (plain(armed).type === "Identifier" && globalPathOf(context, armed) === each.value
              ? isBooleanState(each)
              : isTruth(context, armed)),
        );

        const [, , run] = node.arguments;
        const restarts =
          run !== undefined && armedBy.some(({ value }) => mentions(context, run, value));

        if (state === undefined || restarts || isLocked(context, owner, state.value)) return;

        const handed = nodesIn(context, owner).some(
          (each) =>
            each.type === "Identifier" &&
            each.name === state.set &&
            (each.parent?.type === "ReturnStatement" ||
              each.parent?.type === "Property" ||
              each.parent?.type === "JSXExpressionContainer"),
        );
        const raised = nodesIn(context, owner).some(
          (each) =>
            each.type === "CallExpression" &&
            calleeName(each) === state.set &&
            functionAround(each) !== owner &&
            each.arguments.length > 0 &&
            !names(context, each, "undefined") &&
            !RESTS.has(literalOf(context, each.arguments[0])),
        );

        if (raised || handed) context.report({ node, messageId: "repeat" });
      },
    };
  },
});
