import { defineRule } from "@oxlint/plugins";
import type { ESTree } from "@oxlint/plugins";

import {
  bodyNodes,
  calledName,
  contains,
  functionAround,
  isBefore,
  leaves,
  nodesIn,
} from "../shared/node-walk.ts";
import type { FunctionNode, Node } from "../shared/node-walk.ts";

const MARKS_FIELD = /^fail|^set\w*(?:Error|Problem|Refusal)$/u;

const RESETS_RESULT = new Set(["clear", "refuse"]);

function callsIn(node: Node): Array<ESTree.CallExpression> {
  return [...nodesIn(node)].filter((each) => each.type === "CallExpression");
}

function startsAction(node: Node): boolean {
  if (node.type !== "CallExpression" || calledName(node) !== "run") return false;

  const [action] = node.arguments;

  return action?.type === "Literal" && typeof action.value === "string";
}

function runsAfter(owner: FunctionNode, { alternate, consequent }: ESTree.IfStatement): boolean {
  const starts = bodyNodes(owner).filter((node) => startsAction(node));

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

        if (owner === null || !runsAfter(owner, refusal)) return;

        const called = callsIn(consequent).map((call) => calledName(call) ?? "");

        if (
          called.some((name) => MARKS_FIELD.test(name)) &&
          !called.some((name) => RESETS_RESULT.has(name))
        ) {
          context.report({ node: refusal, messageId: "left" });
        }
      },
    };
  },
});
