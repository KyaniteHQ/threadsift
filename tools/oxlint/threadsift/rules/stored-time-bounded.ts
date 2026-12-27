import { defineRule } from "@oxlint/plugins";

import type { Node } from "../shared/react-code.ts";
import { calleeName, names, nodesIn } from "../shared/react-code.ts";

export const storedTimeBoundedRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description: "Refuse to read a time from browser storage without a look at the clock.",
    },
    messages: {
      ahead:
        "The clock of this device can have been set back since {{field}} was stored, and a stored time in the future then wins every comparison. Bound it by Date.now() in a transform of this schema.",
    },
  },
  createOnce(context) {
    return {
      Property(node) {
        if (
          node.key.type !== "Identifier" ||
          !/(?:At|Until|Time)$/u.test(node.key.name) ||
          !nodesIn(context, node.value).some((each) =>
            ["int", "number"].includes(calleeName(each) ?? ""),
          )
        ) {
          return;
        }

        const reads = nodesIn(context, context.sourceCode.ast).some(
          (each) => calleeName(each) === "getItem",
        );
        let whole: Node = node;

        while (whole.parent !== null && whole.parent.type !== "Program") whole = whole.parent;

        if (reads && !names(context, whole, "Date")) {
          context.report({ node, messageId: "ahead", data: { field: node.key.name } });
        }
      },
    };
  },
});
