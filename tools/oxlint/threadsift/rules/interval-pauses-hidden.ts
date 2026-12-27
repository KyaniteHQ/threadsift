import { defineRule } from "@oxlint/plugins";
import type { Context } from "@oxlint/plugins";

import type { Node } from "../shared/react-code.ts";
import {
  calleeName,
  functionAround,
  functionOf,
  literalOf,
  nodesIn,
  pathOf,
  reached,
  spreadOut,
} from "../shared/react-code.ts";

const FREE =
  /^(?:set[A-Z]|(?:dispatch|now|max|min|ceil|floor|round|clear(?:Interval|Timeout)|String|Number)$)/u;

function asksVisibility(context: Context, node: Node): boolean {
  return spreadOut(context, node).some((each) =>
    /(?:^|\.)(?:hidden|visibilityState)$/u.test(pathOf(context, each) ?? ""),
  );
}

function branches(context: Context, nodes: ReadonlyArray<Node>): boolean {
  return nodes.some(
    (node) =>
      ((node.type === "IfStatement" || node.type === "ConditionalExpression") &&
        asksVisibility(context, node.test)) ||
      (node.type === "LogicalExpression" && asksVisibility(context, node.left)),
  );
}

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
        const name = calleeName(node) ?? "";

        if (/^use\w*(?:Polling|Interval)$/u.test(name) && literalOf(context, first) === true) {
          context.report({ node, messageId: "endless" });
        }

        const tick = functionOf(context, first);
        const repeats =
          name === "setInterval" ||
          (name === "setTimeout" && tick !== null && nodesIn(context, tick).includes(node));

        if (!repeats || first === undefined) return;

        const work = reached(context, tick === null ? [first] : [tick]);
        const around = functionAround(node);
        const follows =
          around !== null &&
          nodesIn(context, functionAround(around) ?? around).some(
            (each) => each.type === "Literal" && each.value === "visibilitychange",
          );
        const works =
          tick === null ||
          work.some(
            (each) =>
              each !== node &&
              each.type === "CallExpression" &&
              !FREE.test(calleeName(each) ?? "") &&
              functionOf(context, each.callee) === null,
          );

        if (works && !follows && !branches(context, work)) {
          context.report({ node, messageId: "hidden" });
        }
      },
    };
  },
});
