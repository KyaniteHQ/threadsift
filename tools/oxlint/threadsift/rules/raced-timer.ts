import { defineRule } from "@oxlint/plugins";
import type { ESTree } from "@oxlint/plugins";

const SIGNAL_POSITION = 2;

function isRace(callee: ESTree.Node): boolean {
  return (
    callee.type === "MemberExpression" &&
    callee.object.type === "Identifier" &&
    callee.object.name === "Promise" &&
    callee.property.type === "Identifier" &&
    (callee.property.name === "race" || callee.property.name === "any")
  );
}

function isKeptTimer(node: ESTree.Node | null): boolean {
  return (
    node?.type === "CallExpression" &&
    node.callee.type === "Identifier" &&
    node.callee.name === "setTimeout" &&
    node.arguments.length <= SIGNAL_POSITION
  );
}

export const racedTimerRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Require an abort signal on a timer that takes part in Promise.race, because the timer that loses the race stays pending.",
    },
    messages: {
      pending:
        "When the other side wins this race, the timer stays pending and keeps the process alive. Give setTimeout a signal as its third argument and abort it when the race ends.",
    },
  },
  createOnce(context) {
    return {
      CallExpression(node) {
        const [raced] = node.arguments;

        if (!isRace(node.callee) || raced?.type !== "ArrayExpression") return;

        for (const element of raced.elements) {
          if (element !== null && isKeptTimer(element)) {
            context.report({ node: element, messageId: "pending" });
          }
        }
      },
    };
  },
});
