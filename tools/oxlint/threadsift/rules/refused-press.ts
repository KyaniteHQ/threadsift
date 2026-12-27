import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree } from "@oxlint/plugins";

import { calledAs } from "../shared/bindings.ts";
import {
  bodyNodes,
  contains,
  functionAround,
  isBefore,
  leaves,
  nodesIn,
} from "../shared/node-walk.ts";
import type { FunctionNode, Node } from "../shared/node-walk.ts";

const RESETS_RESULT = new Set(["clear", "refuse"]);

function callsIn(node: Node): Array<ESTree.CallExpression> {
  return [...nodesIn(node)].filter((each) => each.type === "CallExpression");
}

function startsAction(context: Context, node: Node): boolean {
  if (node.type !== "CallExpression" || calledAs(context, node) !== "run") return false;

  const [action] = node.arguments;

  return action?.type === "Literal" && typeof action.value === "string";
}

function runsAfter(
  context: Context,
  owner: FunctionNode,
  { alternate, consequent }: ESTree.IfStatement,
): boolean {
  const starts = bodyNodes(owner).filter((node) => startsAction(context, node));

  return starts.some(
    (node) =>
      (alternate !== null && contains(alternate, node)) ||
      (leaves(consequent) && isBefore(consequent, node)),
  );
}

export const refusedPressRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Refuse an early return that marks a field of a form and leaves the result of the last action on screen, such as Saved beside a new error.",
    },
    messages: {
      left: "This press ends at a field error, and the line of the last action stays on screen beside it. Reset the result with clear() of the same flow before the return, as useConnect does.",
    },
    schema: [],
  },
  createOnce(context) {
    return {
      IfStatement(refusal) {
        const { consequent } = refusal;
        const owner = functionAround(refusal);

        if (owner === null || !runsAfter(context, owner, refusal)) return;

        const called = callsIn(consequent).map((call) => calledAs(context, call));

        if (called.length > 0 && !called.some((name) => RESETS_RESULT.has(name))) {
          context.report({ node: refusal, messageId: "left" });
        }
      },
    };
  },
});
