import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree } from "@oxlint/plugins";

import { calledMethod, enclosing, FUNCTIONS, propertyOf, someWithin } from "../shared/tree.ts";

function textOf(context: Context, node: ESTree.Node): string {
  return context.sourceCode.getText(node).replaceAll("?", "");
}

function checksSignal(context: Context, scope: ESTree.Node, signal: string): boolean {
  return someWithin(
    scope,
    (inner) =>
      inner.type === "MemberExpression" &&
      ["aborted", "throwIfAborted"].includes(propertyOf(inner) ?? "") &&
      textOf(context, inner.object) === signal,
  );
}

export const abortCheckedRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Require a function that listens for abort to check first whether the signal has aborted already.",
    },
    messages: {
      late: "A signal that has aborted already sends no abort event, so this listener would never run and the wait would last for ever. Check {{signal}}.aborted in this function before or right after you add the listener.",
    },
  },
  createOnce(context) {
    return {
      CallExpression(call) {
        const [event] = call.arguments;

        if (calledMethod(call) !== "addEventListener" || call.callee.type !== "MemberExpression") {
          return;
        }

        if (event?.type !== "Literal" || event.value !== "abort") return;

        const signal = textOf(context, call.callee.object);

        for (
          let scope = enclosing(call, FUNCTIONS);
          scope !== null;
          scope = enclosing(scope, FUNCTIONS)
        ) {
          if (checksSignal(context, scope, signal)) return;
        }

        context.report({ node: call, messageId: "late", data: { signal } });
      },
    };
  },
});
