import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree } from "@oxlint/plugins";

import { resolved } from "../shared/bindings.ts";
import { answerIn, givesHeader, headerSetBy, namesHeader, valueAt } from "../shared/headers.ts";
import { calledMethod, enclosing, FUNCTIONS, precedes, someWithin } from "../shared/tree.ts";

type Node = ESTree.Node;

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

function isComputed(context: Context, call: ESTree.CallExpression, name: Node): boolean {
  return calledMethod(call) === "header" && resolved(context, name).type !== "Literal";
}

function runsBeforeNext(call: Node): boolean {
  const handler = enclosing(call, FUNCTIONS);

  return (
    handler !== null &&
    someWithin(
      handler,
      (inner) =>
        inner.type === "CallExpression" &&
        inner.callee.type === "Identifier" &&
        inner.callee.name === "next" &&
        precedes(call, inner),
    )
  );
}

export const cacheHeadersRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Require the headers that every answer of a kind shares to come from one place, and to reach the answer that is sent.",
    },
    messages: {
      byHand:
        "A cache header set inside one handler is missing on the refusals before it, and nothing sets the headers that go with it. Give the route access(..., { cache }), or take the headers of its kind from src/http/web-headers.ts.",
      tooEarly:
        "A handler such as serveStatic can make its answer without the headers that are set on the context. After next(), set them on context.res with applyHeaders (src/http/response-headers.ts).",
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

        if (name === null) return;

        if (namesHeader(context, name, CACHE_CONTROL)) {
          context.report({ node: call, messageId: "byHand" });
        } else if (isComputed(context, call, name) || runsBeforeNext(call)) {
          context.report({ node: call, messageId: "tooEarly" });
        }
      },
    };
  },
});
