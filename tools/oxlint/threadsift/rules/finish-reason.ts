import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree } from "@oxlint/plugins";

import { nodeReaches } from "../shared/called-source.ts";
import {
  calledName,
  functionAround,
  importedName,
  methodOf,
  nameOf,
  namedBy,
  throughWrappers,
  variableOf,
} from "../shared/test-syntax.ts";

type Node = ESTree.Node;

const GENERATES = /^(?:generate|stream)(?:Text|Object)$/u;

const MODEL_CALLS = /^(?:doGenerate|doStream)$/u;

const REASON = /\bfinishReason\b/u;

function generates(context: Context, node: ESTree.CallExpression): boolean {
  if (MODEL_CALLS.test(methodOf(node) ?? "")) return true;

  return GENERATES.test(importedName(context, node.callee) ?? calledName(node) ?? "");
}

function isHandedBack(node: Node): boolean {
  const whole = throughWrappers(node);
  const { parent } = whole;

  return (
    parent?.type === "ReturnStatement" ||
    (parent?.type === "ArrowFunctionExpression" && parent.body === whole)
  );
}

export const finishReasonRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Refuse code that takes the answer of a model without reading why the model stopped.",
    },
    messages: {
      unread:
        "A model that stopped at its length limit or at a content filter still answers, with part of an answer or none. Read finishReason before the answer is used.",
    },
  },
  createOnce(context) {
    const calls: Array<ESTree.CallExpression> = [];

    return {
      before() {
        calls.length = 0;
      },
      CallExpression(node) {
        calls.push(node);
      },
      "Program:exit"(program) {
        const wrappers = new Set<Node>();
        const found = calls.filter((call) => generates(context, call));
        const seen = new Set<ESTree.CallExpression>(found);

        for (let next = found.pop(); next !== undefined; next = found.pop()) {
          const around = functionAround(next);

          if (nodeReaches(context, around ?? program, REASON)) continue;

          const name = around === null ? null : namedBy(around);

          if (!isHandedBack(next)) {
            context.report({ node: next, messageId: "unread" });
          } else if (name !== null && !wrappers.has(name)) {
            wrappers.add(name);

            for (const call of calls) {
              const isWrapped =
                nameOf(call.callee) !== null &&
                variableOf(context, call.callee) !== null &&
                variableOf(context, call.callee) === variableOf(context, name);

              if (isWrapped && !seen.has(call)) {
                seen.add(call);
                found.push(call);
              }
            }
          }
        }
      },
    };
  },
});
