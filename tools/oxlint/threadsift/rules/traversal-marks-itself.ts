import { defineRule } from "@oxlint/plugins";
import type { Context } from "@oxlint/plugins";

import type { Node } from "../shared/react-code.ts";
import {
  functionAround,
  globalPathOf,
  literalOf,
  pathOf,
  reached,
  spreadOut,
} from "../shared/react-code.ts";

const TRAVERSES = /^(?:history|navigation)\.(?:back|forward|go|traverseTo)$/u;
const RESTS = new Set<unknown>([false, null, 0, ""]);

function testOf(node: Node): Node | null {
  if (node.type === "IfStatement" || node.type === "ConditionalExpression") return node.test;

  return node.type === "LogicalExpression" ? node.left : null;
}

function raisesAndAsks(context: Context, around: Node): boolean {
  const nodes = reached(context, [around]);
  const asked = new Set(
    nodes.flatMap((node) => {
      const test = testOf(node);

      return test === null
        ? []
        : spreadOut(context, test).flatMap((each) => pathOf(context, each) ?? []);
    }),
  );

  return nodes.some(
    (node) =>
      node.type === "AssignmentExpression" &&
      !RESTS.has(literalOf(context, node.right)) &&
      asked.has(pathOf(context, node.left) ?? ""),
  );
}

export const traversalMarksItselfRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description: "Require a function that goes back in history to mark the traversal as pending.",
    },
    messages: {
      twice:
        "The browser goes back later, so a second call before the popstate event reads the old address and goes back twice. Keep the pending traversal in a ref, and return while it is set.",
    },
  },
  createOnce(context) {
    return {
      CallExpression(node) {
        const around = functionAround(node);

        if (
          around !== null &&
          TRAVERSES.test(globalPathOf(context, node.callee)) &&
          !(node.arguments.length > 0 && literalOf(context, node.arguments[0]) === 0) &&
          !raisesAndAsks(context, around)
        ) {
          context.report({ node, messageId: "twice" });
        }
      },
    };
  },
});
