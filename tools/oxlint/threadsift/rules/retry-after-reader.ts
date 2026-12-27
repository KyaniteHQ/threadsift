import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree } from "@oxlint/plugins";

import { definitionOf } from "../shared/bindings.ts";
import type { Name } from "../shared/bindings.ts";
import { argumentsOf, nameOfKey, sourceOf } from "../shared/const-source.ts";

const HEADER = /^(?:retry[-_]?after|(?:x-)?rate-?limit-?reset)$/iu;

const READERS = new Set([
  "Number",
  "parseInt",
  "parseFloat",
  "parse",
  "safeParse",
  "Date",
  "wholeMillisecondsOf",
]);

const OWN = new Set(["retryAfterMs", "rateLimitResetAt"]);

const ARITHMETIC = new Set(["*", "/", "-", "%", "|", ">>", ">>>"]);

const MAX_CALLS = 3;

function isRetryAfter(context: Context, node: ESTree.Node | null | undefined, depth = 0): boolean {
  if (node === null || node === undefined || depth > MAX_CALLS) return false;
  if (node.type === "Identifier" && HEADER.test(node.name)) return true;

  const source = sourceOf(context, node);

  if (source.type === "Identifier") {
    return (
      HEADER.test(source.name) ||
      isDestructured(context, source) ||
      argumentsOf(context, source).some((given) => isRetryAfter(context, given, depth + 1))
    );
  }
  if (source.type === "Literal") {
    return typeof source.value === "string" && HEADER.test(source.value);
  }
  if (source.type === "MemberExpression") {
    return (
      HEADER.test(nameOfKey(source.property) ?? "") || isRetryAfter(context, source.object, depth)
    );
  }
  if (source.type === "LogicalExpression") return isRetryAfter(context, source.left, depth);
  if (source.type === "AwaitExpression") return isRetryAfter(context, source.argument, depth);
  if (source.type !== "CallExpression" || source.callee.type === "Super") return false;

  return (
    !isReader(source.callee) &&
    (source.arguments.some((argument) => isRetryAfter(context, argument, depth)) ||
      (source.callee.type === "MemberExpression" &&
        isRetryAfter(context, source.callee.object, depth)))
  );
}

function isDestructured(context: Context, name: Name): boolean {
  const { node } = definitionOf(context, name) ?? {};
  const pattern = node?.type === "VariableDeclarator" ? node.id : null;

  return (
    pattern?.type === "ObjectPattern" &&
    pattern.properties.some(
      (property) =>
        property.type === "Property" &&
        property.value.type === "Identifier" &&
        property.value.name === name.name &&
        HEADER.test(nameOfKey(property.key) ?? ""),
    )
  );
}

function isReader(callee: ESTree.Node): boolean {
  if (callee.type === "Identifier") {
    return READERS.has(callee.name) || OWN.has(callee.name);
  }

  return callee.type === "MemberExpression" && READERS.has(nameOfKey(callee.property) ?? "");
}

export const retryAfterReaderRule = defineRule({
  meta: {
    type: "problem",
    docs: { description: "Read a wait that an answer asks for only through the shared readers." },
    messages: {
      own: "Read Retry-After with retryAfterMs (src/core/kernel/retry-after.ts), which takes seconds and dates and caps the wait, and a reset time with rateLimitResetAt beside it. A value read by hand has no cap, so one odd answer from outside can stop a job for years.",
    },
  },
  createOnce(context) {
    const judgeCall = (node: ESTree.CallExpression | ESTree.NewExpression): void => {
      const { callee } = node;
      const isOwn = callee.type === "Identifier" && OWN.has(callee.name);

      if (!isOwn && isReader(callee) && isRetryAfter(context, node.arguments[0])) {
        context.report({ node, messageId: "own" });
      }
    };

    return {
      CallExpression: judgeCall,
      NewExpression: judgeCall,
      UnaryExpression(node) {
        if (node.operator === "+" && isRetryAfter(context, node.argument)) {
          context.report({ node, messageId: "own" });
        }
      },
      BinaryExpression(node) {
        if (
          ARITHMETIC.has(node.operator) &&
          [node.left, node.right].some((side) => isRetryAfter(context, side))
        ) {
          context.report({ node, messageId: "own" });
        }
      },
    };
  },
});
