import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree } from "@oxlint/plugins";

import { nameOfKey, sourceOf } from "../shared/const-source.ts";

const HEADER = /^(?:retry[-_]?after)$/iu;

const READERS = new Set(["Number", "parseInt", "parseFloat", "parse", "safeParse", "Date"]);

const ARITHMETIC = new Set(["*", "/", "-", "%", "|", ">>", ">>>"]);

function isRetryAfter(context: Context, node: ESTree.Node | null | undefined): boolean {
  if (node === null || node === undefined) return false;
  if (node.type === "Identifier" && HEADER.test(node.name)) return true;

  const source = sourceOf(context, node);

  if (source.type === "Identifier") return HEADER.test(source.name);
  if (source.type === "Literal") {
    return typeof source.value === "string" && HEADER.test(source.value);
  }
  if (source.type === "MemberExpression") {
    return HEADER.test(nameOfKey(source.property) ?? "") || isRetryAfter(context, source.object);
  }
  if (source.type === "LogicalExpression") return isRetryAfter(context, source.left);
  if (source.type === "AwaitExpression") return isRetryAfter(context, source.argument);
  if (source.type !== "CallExpression" || source.callee.type === "Super") return false;

  return (
    !isReader(source.callee) &&
    (source.arguments.some((argument) => isRetryAfter(context, argument)) ||
      (source.callee.type === "MemberExpression" && isRetryAfter(context, source.callee.object)))
  );
}

function isReader(callee: ESTree.Node): boolean {
  if (callee.type === "Identifier") {
    return READERS.has(callee.name) || callee.name === "retryAfterMs";
  }

  return callee.type === "MemberExpression" && READERS.has(nameOfKey(callee.property) ?? "");
}

export const retryAfterReaderRule = defineRule({
  meta: {
    type: "problem",
    docs: { description: "Read the Retry-After header only through retryAfterMs." },
    messages: {
      own: "Read Retry-After with retryAfterMs (src/core/kernel/retry-after.ts). It takes seconds and dates and caps the wait. A value read by hand has no cap, so one odd answer from outside can stop a job for years.",
    },
  },
  createOnce(context) {
    const judgeCall = (node: ESTree.CallExpression | ESTree.NewExpression): void => {
      const { callee } = node;
      const isOwn = callee.type === "Identifier" && callee.name === "retryAfterMs";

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
        if (ARITHMETIC.has(node.operator) && isRetryAfter(context, node.left)) {
          context.report({ node, messageId: "own" });
        }
      },
    };
  },
});
