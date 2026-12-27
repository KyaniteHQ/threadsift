import { defineRule } from "@oxlint/plugins";
import type { Context } from "@oxlint/plugins";

import type { Node } from "../shared/react-code.ts";
import {
  attributesOf,
  calleeName,
  cleanupOf,
  isEffect,
  nodesIn,
  pathOf,
  reached,
  variableOf,
} from "../shared/react-code.ts";

const ENDS = new Set(["close", "hidePopover", "remove"]);
const DOM_CALLS = new Set(["focus", "scrollIntoView", "show", "showModal", "showPopover"]);

function isDom(context: Context, receiver: Node, path: string): boolean {
  const [name = ""] = path.split(".");
  const nodes = nodesIn(context, context.sourceCode.ast);

  return nodes.some((node) => {
    if (node.type === "JSXOpeningElement") {
      const ref = attributesOf(context, node).given.get("ref");

      return ref?.type === "JSXExpressionContainer" && pathOf(context, ref.expression) === name;
    }

    if (
      node.type === "CallExpression" &&
      node.callee.type === "MemberExpression" &&
      DOM_CALLS.has(calleeName(node) ?? "")
    ) {
      return pathOf(context, node.callee.object) === path;
    }

    return (
      node.type === "Identifier" &&
      node.name === name &&
      variableOf(context, node)?.identifiers.includes(node) === true &&
      /HTML\w*Element|<Element/u.test(context.sourceCode.getText(node.parent ?? receiver))
    );
  });
}

export const cleanupKeepsDomRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Refuse an effect cleanup that closes or removes the element React is taking away.",
    },
    messages: {
      early:
        "This cleanup changes the element before the cleanups of the components inside it have run, so a last measure or save sees a closed element. React removes the element itself.",
    },
  },
  createOnce(context) {
    return {
      CallExpression(node) {
        const [effect] = node.arguments;
        const cleanup = isEffect(node) && effect !== undefined ? cleanupOf(context, effect) : null;

        if (cleanup === null) return;

        for (const call of reached(context, [cleanup])) {
          const receiver =
            call.type === "CallExpression" &&
            call.callee.type === "MemberExpression" &&
            call.arguments.length === 0 &&
            ENDS.has(calleeName(call) ?? "")
              ? call.callee.object
              : null;
          const path = receiver === null ? null : pathOf(context, receiver);

          if (receiver === null || path === null || !path.endsWith(".current")) continue;

          if (calleeName(call) === "hidePopover" || isDom(context, receiver, path)) {
            context.report({ node: call, messageId: "early" });
          }
        }
      },
    };
  },
});
