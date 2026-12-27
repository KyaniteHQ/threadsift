import { defineRule } from "@oxlint/plugins";

import { calleeName, isEffect, isFunction, nodesIn } from "../shared/react-code.ts";

export const noEffectFanOutRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Refuse an effect that starts one task per list element and stops them all in its cleanup.",
    },
    messages: {
      fanOut:
        "This effect starts one task for each element, with no limit on how many run at once, and every change of the list stops and restarts all of them. Give the list to one long-lived scheduler that adds and drops single elements and caps the running ones, as ItemPolling (web/src/store/item-polling.ts) does.",
    },
  },
  createOnce(context) {
    return {
      CallExpression(node) {
        if (!isEffect(node)) return;
        const [effect] = node.arguments;
        if (effect === undefined || !isFunction(effect)) return;
        const own = nodesIn(context, effect, { nested: false });
        const looped = new Set(
          nodesIn(context, effect).flatMap((each) => {
            if (each.type === "ForOfStatement" && each.right.type === "Identifier") {
              return [each.right.name];
            }
            return each.type === "CallExpression" &&
              calleeName(each) === "forEach" &&
              each.callee.type === "MemberExpression" &&
              each.callee.object.type === "Identifier"
              ? [each.callee.object.name]
              : [];
          }),
        );
        for (const each of own) {
          if (
            each.type === "VariableDeclarator" &&
            each.id.type === "Identifier" &&
            each.init !== null &&
            calleeName(each.init) === "map" &&
            looped.has(each.id.name)
          ) {
            context.report({ node: each, messageId: "fanOut" });
          }
        }
      },
    };
  },
});
