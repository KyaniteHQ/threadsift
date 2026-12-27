import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree } from "@oxlint/plugins";

import { definitionOf } from "../shared/bindings.ts";
import { calledMethod } from "../shared/tree.ts";

type Node = ESTree.Node;

const ANSWERS: ReadonlySet<string | null> = new Set([
  "json",
  "body",
  "text",
  "html",
  "newResponse",
]);

const UNAUTHORIZED = 401;

const METHOD_NOT_ALLOWED = 405;

const CACHE_CONTROL = "cache-control";

const REQUEST_NAMES: ReadonlySet<string | null> = new Set([
  "accept",
  "accept-encoding",
  "authorization",
  "content-type",
  "user-agent",
]);

const CONTENT_LENGTH = "content-length";

function keyOf(property: Node): string | null {
  if (property.type !== "Property") return null;

  if (property.key.type === "Literal") return String(property.key.value).toLowerCase();

  return property.key.type === "Identifier" ? property.key.name.toLowerCase() : null;
}

function setsLength(node: Node | undefined): boolean {
  return (
    node?.type === "ObjectExpression" &&
    node.properties.some((property) => keyOf(property) === CONTENT_LENGTH)
  );
}

const NO_STORE = "no-store";

function isLiteral(node: Node | undefined, value: string | number): boolean {
  return node?.type === "Literal" && node.value === value;
}

function isConstant(node: Node): boolean {
  return node.type === "Identifier" && /^[A-Z][A-Z\d_]*$/u.test(node.name);
}

function valueAt(node: ESTree.ObjectExpression, name: string): Node | null {
  const property = node.properties.find((each) => keyOf(each) === name);

  return property?.type === "Property" ? property.value : null;
}

function refusesUnchallenged(node: ESTree.ObjectExpression): boolean {
  return (
    isLiteral(valueAt(node, "status") ?? undefined, UNAUTHORIZED) &&
    valueAt(node, "challenge") === null &&
    valueAt(node, "headers") === null
  );
}

function letsBrowserGuess(node: ESTree.ObjectExpression): boolean {
  const kept = valueAt(node, CACHE_CONTROL);

  return (
    kept !== null &&
    !isLiteral(kept, NO_STORE) &&
    valueAt(node, "x-content-type-options") === null &&
    !node.properties.some(({ type }) => type === "SpreadElement")
  );
}

function spreadsOverHeaders(node: ESTree.ObjectExpression): boolean {
  return (
    node.properties.some((property) => REQUEST_NAMES.has(keyOf(property))) &&
    node.properties.some(
      (property) => property.type === "SpreadElement" && !isConstant(property.argument),
    )
  );
}

function isSized(context: Context, body: Node | undefined): boolean {
  if (body === undefined) return false;

  if (body.type !== "Identifier") return calledMethod(body) === "sizedBody";

  const definition = definitionOf(context, body);

  return (
    definition?.node.type === "VariableDeclarator" &&
    definition.node.init !== null &&
    calledMethod(definition.node.init) === "sizedBody"
  );
}

export const answerHeadersRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Require a WWW-Authenticate challenge with every 401, and a body of known length under every Content-Length.",
    },
    messages: {
      challenge:
        "RFC 9110 requires a WWW-Authenticate header on every 401. Pass challengeOf(...) (src/http/bearer.ts) as the headers. When the secret travels in the body, answer 403.",
      allow:
        "RFC 9110 requires an Allow header on every 405. Leave the refusal to refusingMethods (src/http/refusals.ts), which answers for every route.",
      byHand:
        "A cache header set inside one handler is missing on the refusals before it, and nothing sets the headers that go with it. Give the route access(..., { cache }), or take the headers of its kind from src/http/web-headers.ts.",
      tooEarly:
        "A handler such as serveStatic can make its answer without the headers that are set on the context. After next(), set them on context.res with applyHeaders (src/http/response-headers.ts).",
      guess:
        'Without X-Content-Type-Options a browser may run a stored file as another type. Add "X-Content-Type-Options": "nosniff" here.',
      spread:
        "A spread keeps both spellings of one header, such as Accept and accept, and the target then sends both. Merge the caller's headers with withCallerHeaders (src/core/kernel/network.ts).",
      length:
        "The Workers runtime ignores a Content-Length that code sets on a stream, so the client sees no size and takes a cut download for a whole one. Make the body with ports.sizedBody(stream, size).",
    },
  },
  createOnce(context) {
    return {
      ObjectExpression(node) {
        if (refusesUnchallenged(node)) context.report({ node, messageId: "challenge" });

        if (letsBrowserGuess(node)) context.report({ node, messageId: "guess" });

        if (spreadsOverHeaders(node)) context.report({ node, messageId: "spread" });
      },
      CallExpression(call) {
        const [name, given] = call.arguments;

        if (calledMethod(call) === "header" && given !== undefined && name !== undefined) {
          if (name.type !== "Literal") context.report({ node: call, messageId: "tooEarly" });
          else if (String(name.value).toLowerCase() === CACHE_CONTROL) {
            context.report({ node: call, messageId: "byHand" });
          }
        }

        if (!ANSWERS.has(calledMethod(call))) return;

        const [body, status, headers] = call.arguments;

        if (status?.type === "Literal" && status.value === UNAUTHORIZED && headers === undefined) {
          context.report({ node: status, messageId: "challenge" });
        }

        if (isLiteral(status, METHOD_NOT_ALLOWED) && headers === undefined) {
          context.report({ node: call, messageId: "allow" });
        }

        if (setsLength(headers) && !isSized(context, body)) {
          context.report({ node: call, messageId: "length" });
        }
      },
    };
  },
});
