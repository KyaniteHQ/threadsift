import { defineRule } from "@oxlint/plugins";
import type { ESTree } from "@oxlint/plugins";

const HEADER = /^(?:retry[-_]?after)$/iu;

const READERS = new Set(["Number", "parseInt", "parseFloat", "parse"]);

function nameOf(node: ESTree.Node | undefined): string {
  if (node?.type === "ChainExpression") return nameOf(node.expression);
  if (node?.type === "Identifier") return node.name;
  if (node?.type === "Literal") return String(node.value);
  if (node?.type === "MemberExpression") return nameOf(node.property);
  if (node?.type === "LogicalExpression") return nameOf(node.left);
  if (node?.type === "CallExpression") {
    const [first] = node.arguments;

    return nameOf(first);
  }

  return "";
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
    return {
      CallExpression(node) {
        const { callee, arguments: args } = node;
        const [read] = args;
        const name = callee.type === "Super" ? "" : nameOf(callee);

        if (READERS.has(name) && HEADER.test(nameOf(read))) {
          context.report({ node, messageId: "own" });
        }
      },
    };
  },
});
