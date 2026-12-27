import { defineRule } from "@oxlint/plugins";

import { calleeName, functionAround, nameOfFunction } from "../shared/react-code.ts";

const CLOSES = /^(?:close|dismiss|goBack)(?:[A-Z]|$)/u;

export const closeIsNotAVisitRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description: "Refuse to push a history entry from a function that closes a view.",
    },
    messages: {
      forward:
        "Closing through navigate adds a history entry, so the browser's Back button opens the closed view again. Go through leave (web/src/base/routing.ts), which returns to the entry that opened the view or replaces it.",
    },
  },
  createOnce(context) {
    return {
      CallExpression(node) {
        const name = calleeName(node);
        if (name !== "navigate" && name !== "pushState") return;
        for (let around = functionAround(node); around !== null; around = functionAround(around)) {
          if (CLOSES.test(nameOfFunction(around) ?? "")) {
            context.report({ node, messageId: "forward" });
            return;
          }
        }
      },
    };
  },
});
