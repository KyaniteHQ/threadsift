import { defineRule } from "@oxlint/plugins";

import { calleeName, functionAround, isEffect, variableOf } from "../shared/react-code.ts";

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
        if (
          !["close", "remove", "hidePopover"].includes(calleeName(node) ?? "") ||
          node.callee.type !== "MemberExpression" ||
          node.arguments.length > 0
        ) {
          return;
        }
        const cleanup = functionAround(node);
        const effect = cleanup === null ? null : functionAround(cleanup);
        if (
          cleanup?.parent?.type !== "ReturnStatement" ||
          effect?.parent?.type !== "CallExpression" ||
          !isEffect(effect.parent)
        ) {
          return;
        }
        const { object } = node.callee;
        const definition = variableOf(context, object)?.defs[0]?.node;
        const from = definition?.type === "VariableDeclarator" ? definition.init : object;
        if (
          from?.type === "MemberExpression" &&
          from.property.type === "Identifier" &&
          from.property.name === "current"
        ) {
          context.report({ node, messageId: "early" });
        }
      },
    };
  },
});
