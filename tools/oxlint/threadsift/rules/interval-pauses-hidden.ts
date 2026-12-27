import { defineRule } from "@oxlint/plugins";

import { calleeName, functionOf, names } from "../shared/react-code.ts";

export const intervalPausesHiddenRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description: "Require an interval in the web app to stop working while its tab is hidden.",
    },
    messages: {
      hidden:
        "This interval keeps running in a tab nobody looks at. Poll through usePolling (web/src/base/use-polling.ts), or return while document.hidden is true.",
      endless:
        "This poll never ends while the component is mounted. Give it a condition that turns false when nothing is left to wait for or nobody can see the result.",
    },
  },
  createOnce(context) {
    return {
      CallExpression(node) {
        const [first] = node.arguments;
        if (
          /^use\w*(?:Polling|Interval)$/u.test(calleeName(node) ?? "") &&
          first?.type === "Literal" &&
          first.value === true
        ) {
          context.report({ node, messageId: "endless" });
        }
        if (calleeName(node) !== "setInterval") return;
        const tick = functionOf(context, first);
        if (
          tick === null ||
          !(names(context, tick, "hidden") || names(context, tick, "visibilityState"))
        ) {
          context.report({ node, messageId: "hidden" });
        }
      },
    };
  },
});
