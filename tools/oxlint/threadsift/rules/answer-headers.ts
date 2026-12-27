import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree } from "@oxlint/plugins";

import { resolved } from "../shared/bindings.ts";
import {
  answerIn,
  givesHeader,
  headerNameOf,
  headerSetBy,
  isNumber,
  namesHeader,
  valueAt,
} from "../shared/headers.ts";
import type { Answer } from "../shared/headers.ts";
import { calledMethod, propertyOf } from "../shared/tree.ts";

type Node = ESTree.Node;

const UNAUTHORIZED = 401;

const METHOD_NOT_ALLOWED = 405;

const CONTENT_LENGTH = "content-length";

const REQUEST_NAMES: ReadonlySet<string | null> = new Set([
  "accept",
  "accept-encoding",
  "authorization",
  "content-type",
  "user-agent",
]);

const REQUIRED = [
  { status: UNAUTHORIZED, header: "www-authenticate", messageId: "challenge" },
  { status: METHOD_NOT_ALLOWED, header: "allow", messageId: "allow" },
] as const;

const NO_ANSWER: Answer = { body: null, status: null, headers: null };

function isRefusalRecord(node: ESTree.ObjectExpression): boolean {
  const { parent } = node;

  return !(
    (parent.type === "CallExpression" || parent.type === "NewExpression") &&
    parent.arguments.some((argument) => argument === node)
  );
}

function refusesUnchallenged(context: Context, node: ESTree.ObjectExpression): boolean {
  return (
    isRefusalRecord(node) &&
    isNumber(context, valueAt(node, "status"), UNAUTHORIZED) &&
    valueAt(node, "challenge") === null &&
    givesHeader(context, valueAt(node, "headers"), "www-authenticate") === "no"
  );
}

function isConstant(node: Node): boolean {
  return node.type === "Identifier" && /^[A-Z][A-Z\d_]*$/u.test(node.name);
}

function spreadNames(node: Node): string {
  if (node.type === "Identifier") return node.name;

  return propertyOf(node) ?? "";
}

function spreadsOverHeaders(properties: ReadonlyArray<Node>): boolean {
  const spreads = properties.flatMap((each) =>
    each.type === "SpreadElement" ? [each.argument] : [],
  );

  const ownNames = properties.some((property) => REQUEST_NAMES.has(headerNameOf(property)));

  return spreads.some(
    (spread) =>
      !isConstant(spread) &&
      (ownNames || (spreads.length > 1 && /headers$/iu.test(spreadNames(spread)))),
  );
}

function assignsOverHeaders(call: ESTree.CallExpression): boolean {
  if (calledMethod(call) !== "assign" || call.callee.type !== "MemberExpression") return false;

  if (spreadNames(call.callee.object) !== "Object") return false;

  return call.arguments.some(
    (argument) =>
      argument.type === "ObjectExpression" &&
      argument.properties.some((property) => REQUEST_NAMES.has(headerNameOf(property))),
  );
}

function isSized(context: Context, body: Node | null): boolean {
  return body !== null && calledMethod(resolved(context, body)) === "sizedBody";
}

function lacking(context: Context, { status, headers }: Answer) {
  return REQUIRED.find(
    (required) =>
      isNumber(context, status, required.status) &&
      givesHeader(context, headers, required.header) === "no",
  );
}

function statusAlone(context: Context, node: Node): Answer | null {
  if (node.type === "CallExpression" && calledMethod(node) === "status") {
    return { body: null, status: node.arguments[0] ?? null, headers: null };
  }

  if (node.type !== "NewExpression" || spreadNames(node.callee) !== "HTTPException") return null;

  const [status, options] = node.arguments;

  return options !== undefined && givesHeader(context, options, "res") !== "no"
    ? null
    : { body: null, status: status ?? null, headers: null };
}

export const answerHeadersRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Require the headers that a status needs, one spelling of each request header, and a body of known length under every Content-Length.",
    },
    messages: {
      challenge:
        "RFC 9110 requires a WWW-Authenticate header on every 401. Pass challengeOf(...) (src/http/bearer.ts) as the headers. When the secret travels in the body, answer 403.",
      allow:
        "RFC 9110 requires an Allow header on every 405. Leave the refusal to refusingMethods (src/http/refusals.ts), which answers for every route.",
      spread:
        "A spread keeps both spellings of one header, such as Accept and accept, and the target then sends both. Merge the caller's headers with withCallerHeaders (src/core/kernel/network.ts).",
      length:
        "The Workers runtime ignores a Content-Length that code sets on a stream, so the client sees no size and takes a cut download for a whole one. Make the body with ports.sizedBody(stream, size).",
    },
  },
  createOnce(context) {
    const checkAnswer = (node: ESTree.CallExpression | ESTree.NewExpression) => {
      const answer = answerIn(context, node);
      const required = lacking(context, answer ?? statusAlone(context, node) ?? NO_ANSWER);

      if (required !== undefined) context.report({ node, messageId: required.messageId });

      if (
        answer !== null &&
        givesHeader(context, answer.headers, CONTENT_LENGTH) === "yes" &&
        !isSized(context, answer.body)
      ) {
        context.report({ node, messageId: "length" });
      }
    };

    return {
      ObjectExpression(node) {
        if (refusesUnchallenged(context, node)) context.report({ node, messageId: "challenge" });

        if (spreadsOverHeaders(node.properties)) context.report({ node, messageId: "spread" });
      },
      NewExpression: checkAnswer,
      CallExpression(call) {
        checkAnswer(call);

        if (assignsOverHeaders(call)) context.report({ node: call, messageId: "spread" });

        const name = headerSetBy(call);

        if (name !== null && namesHeader(context, name, CONTENT_LENGTH)) {
          context.report({ node: call, messageId: "length" });
        }
      },
    };
  },
});
