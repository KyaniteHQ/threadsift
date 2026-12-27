import { defineRule } from "@oxlint/plugins";

import type { Node } from "../shared/react-code.ts";
import { calleeName, functionAround, nodesIn, stateHeldAround } from "../shared/react-code.ts";

export const noStateGuardRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description: "Refuse a state variable as the guard of a task that is running.",
    },
    messages: {
      late: "{{value}} changes at the next render, so a second press in the same frame passes this check. Hold the running task in a ref that is set before the first await, or run the task through useGuard (web/src/base/use-form.ts).",
    },
  },
  createOnce(context) {
    return {
      IfStatement(node) {
        const run = functionAround(node);
        if (run === null) return;
        const exits =
          node.consequent.type === "ReturnStatement" ||
          (node.consequent.type === "BlockStatement" &&
            node.consequent.body.at(-1)?.type === "ReturnStatement");
        if (!exits) return;
        const tested = (test: Node): ReadonlyArray<string> =>
          test.type === "LogicalExpression"
            ? [...tested(test.left), ...tested(test.right)]
            : test.type === "Identifier"
              ? [test.name]
              : [];
        const guards = tested(node.test);
        const state = stateHeldAround(context, run).find(({ value }) => guards.includes(value));
        if (state === undefined) return;
        const starts = nodesIn(context, run, { nested: false }).some(
          (each) =>
            each.type === "CallExpression" &&
            calleeName(each) === state.set &&
            each.arguments[0]?.type === "Literal" &&
            each.arguments[0].value === true,
        );
        if (starts) context.report({ node, messageId: "late", data: { value: state.value } });
      },
    };
  },
});
