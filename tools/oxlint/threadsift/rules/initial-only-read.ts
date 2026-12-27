import { defineRule } from "@oxlint/plugins";

import { calleeName, variableOf } from "../shared/react-code.ts";

export const initialOnlyReadRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description: "Refuse a reducer that takes a read once and never hears of the next one.",
    },
    messages: {
      once: "useReducer reads {{value}} only for the first render, so a newer read never reaches the state. Dispatch the new value when it differs from the one seen last, as useAdoptRead in web/src/reader/use-note.ts does.",
    },
  },
  createOnce(context) {
    return {
      CallExpression(node) {
        const held = node.arguments[1];
        if (calleeName(node) !== "useReducer" || held?.type !== "Identifier") return;
        const variable = variableOf(context, held);
        if (variable?.defs[0]?.type === "Parameter" && variable.references.length === 1) {
          context.report({ node, messageId: "once", data: { value: held.name } });
        }
      },
    };
  },
});
