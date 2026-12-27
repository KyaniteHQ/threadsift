import { defineRule } from "@oxlint/plugins";

import { functionAround, nameOfFunction, names } from "../shared/react-code.ts";

export const reducerReadsStateRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description: "Require a reducer to look at the state an event leaves.",
    },
    messages: {
      blind:
        "This event answers with a new state without looking at the one it leaves, so it also ends a task that is still running. Name the kinds of state in which the event counts and return the state unchanged in the others.",
    },
  },
  createOnce(context) {
    return {
      SwitchCase(node) {
        const owner = functionAround(node);
        const [state] = owner?.params ?? [];
        if (
          owner === null ||
          state?.type !== "Identifier" ||
          !/^reduce|Reducer$/u.test(nameOfFunction(owner) ?? "") ||
          node.test === null
        ) {
          return;
        }
        const last = node.consequent.at(-1);
        if (
          last?.type === "ReturnStatement" &&
          last.argument?.type === "ObjectExpression" &&
          !node.consequent.some((each) => names(context, each, state.name))
        ) {
          context.report({ node, messageId: "blind" });
        }
      },
    };
  },
});
