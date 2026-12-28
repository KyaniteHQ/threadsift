import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree } from "@oxlint/plugins";

import { answerIn, givesHeader, headerSetBy, namesHeader, valueAt } from "../shared/headers.ts";

const CACHE_CONTROL = "cache-control";

const NO_SNIFF = "x-content-type-options";

function letsBrowserGuess(context: Context, node: ESTree.ObjectExpression): boolean {
  const kept = valueAt(node, CACHE_CONTROL);

  return (
    kept !== null &&
    !namesHeader(context, kept, "no-store") &&
    givesHeader(context, node, NO_SNIFF) === "no"
  );
}

export const cacheHeadersRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description: "Require the headers that every answer of a kind shares to come from one place.",
    },
    messages: {
      byHand:
        "A cache header set inside one handler is missing on the refusals before it, and nothing sets the headers that go with it. Give the route access(..., { cache }), or take the headers of its kind from src/http/web-headers.ts.",
      guess:
        'Without X-Content-Type-Options a browser may run a stored file as another type. Add "X-Content-Type-Options": "nosniff" here.',
    },
  },
  createOnce(context) {
    const checkAnswer = (node: ESTree.CallExpression | ESTree.NewExpression) => {
      const headers = answerIn(context, node)?.headers ?? null;

      if (givesHeader(context, headers, CACHE_CONTROL) === "yes") {
        context.report({ node, messageId: "byHand" });
      }
    };

    return {
      ObjectExpression(node) {
        if (letsBrowserGuess(context, node)) context.report({ node, messageId: "guess" });
      },
      NewExpression: checkAnswer,
      CallExpression(call) {
        checkAnswer(call);

        const name = headerSetBy(call);

        if (name !== null && namesHeader(context, name, CACHE_CONTROL)) {
          context.report({ node: call, messageId: "byHand" });
        }
      },
    };
  },
});
