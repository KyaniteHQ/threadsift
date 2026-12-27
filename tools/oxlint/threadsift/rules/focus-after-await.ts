import { defineRule } from "@oxlint/plugins";
import type { ESTree } from "@oxlint/plugins";

import { isFunction } from "../shared/jsx.ts";
import type { FunctionNode } from "../shared/jsx.ts";

const LOOKS = /\bactiveElement\b|\bwatchFocus\(/u;

function functionOf(node: ESTree.Node): FunctionNode | null {
  let at = node.parent;

  while (at !== null && !isFunction(at)) at = at.parent;

  return at;
}

function followsThen(handler: FunctionNode): boolean {
  const { parent } = handler;

  return (
    parent?.type === "CallExpression" &&
    parent.callee.type === "MemberExpression" &&
    parent.callee.property.type === "Identifier" &&
    /^(?:then|finally)$/u.test(parent.callee.property.name)
  );
}

export const focusAfterAwaitRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description: "Focus moves after a wait only when the owner has not moved it meanwhile.",
    },
    messages: {
      stolen:
        "The owner may have moved on while this waited, and focus() takes the keyboard back. Start watchFocus() of web/src/base/focus-watch.ts before the wait and move focus only when unmoved() is true.",
    },
  },
  createOnce(context) {
    let waits = new Map<FunctionNode, number>();

    return {
      before() {
        waits = new Map();
      },
      AwaitExpression(node) {
        const owner = functionOf(node);

        if (owner !== null && !waits.has(owner)) waits.set(owner, node.range[0]);
      },
      "CallExpression:exit"(node) {
        const { callee } = node;

        if (
          callee.type !== "MemberExpression" ||
          callee.property.type !== "Identifier" ||
          callee.property.name !== "focus" ||
          (callee.object.type === "Identifier" && callee.object.name === "window")
        ) {
          return;
        }

        const owner = functionOf(node);

        if (owner === null) return;

        const waited = waits.get(owner);
        const late = (waited !== undefined && waited < node.range[0]) || followsThen(owner);

        if (late && !LOOKS.test(context.sourceCode.getText(owner))) {
          context.report({ node, messageId: "stolen" });
        }
      },
    };
  },
});
