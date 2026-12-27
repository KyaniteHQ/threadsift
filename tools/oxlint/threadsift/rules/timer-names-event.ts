import { defineRule } from "@oxlint/plugins";

import { calleeName, functionAround, nodesIn, statesOf } from "../shared/react-code.ts";

export const timerNamesEventRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description: "Refuse a timer armed by a flag that a repeated event leaves unchanged.",
    },
    messages: {
      repeat:
        "A second event sets {{value}} to true again, which changes nothing, so the timer of the first one runs on. Arm the timer with a value that each event changes, such as a count of presses.",
    },
  },
  createOnce(context) {
    return {
      CallExpression(node) {
        const [armed] = node.arguments;
        const owner = functionAround(node);
        if (calleeName(node) !== "useAfter" || armed?.type !== "Identifier" || owner === null) {
          return;
        }
        const state = statesOf(context, owner).find(({ value }) => value === armed.name);
        if (state === undefined) return;
        const raised = nodesIn(context, owner).some(
          (each) =>
            each.type === "CallExpression" &&
            calleeName(each) === state.set &&
            each.arguments[0]?.type === "Literal" &&
            each.arguments[0].value === true,
        );
        if (raised) context.report({ node, messageId: "repeat", data: { value: armed.name } });
      },
    };
  },
});
