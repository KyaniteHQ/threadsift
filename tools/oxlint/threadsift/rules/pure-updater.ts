import { defineRule } from "@oxlint/plugins";

import { definitionOf } from "../shared/bindings.ts";
import { contains, isFunction, memberName, nodesIn } from "../shared/node-walk.ts";
import { setterOf } from "../shared/state-setters.ts";

const SETTER = /^set[A-Z]/u;

export const pureUpdaterRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Refuse a ref read in the function that a state setter gets: it runs later, so it joins the state on screen with a control that has moved on since the answer.",
    },
    messages: {
      live: "This function runs when React applies the state, and the ref then holds what the screen asks for now, not what the state on screen was read for. Keep the value in the state and read it from there, or read the ref before the setter when the value of this moment is meant.",
    },
    schema: [],
  },
  createOnce(context) {
    return {
      CallExpression(call) {
        const [updater] = call.arguments;

        if (call.callee.type !== "Identifier" || !SETTER.test(call.callee.name)) return;

        if (updater === undefined || !isFunction(updater)) return;

        if (updater.params.length === 0 || setterOf(context, call.callee) === null) return;

        for (const node of nodesIn(updater)) {
          if (node.type !== "MemberExpression" || memberName(node) !== "current") continue;

          if (node.object.type !== "Identifier") continue;

          const definition = definitionOf(context, node.object);

          if (definition !== null && !contains(updater, definition.node)) {
            context.report({ node, messageId: "live" });
          }
        }
      },
    };
  },
});
