import { defineRule } from "@oxlint/plugins";

import { calleeName, functionAround, isFunction, names, nodesIn } from "../shared/react-code.ts";

export const pairedLayoutCleanupRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description: "Refuse to undo in a passive effect what a layout effect did.",
    },
    messages: {
      late: "A passive cleanup runs after the next layout effect, so it undoes what the new one just set. Undo it in the cleanup of the layout effect itself.",
    },
  },
  createOnce(context) {
    return {
      CallExpression(node) {
        if (calleeName(node) !== "useEffect") return;
        const [effect, uses] = node.arguments;
        const owner = functionAround(node);
        if (
          owner === null ||
          effect?.type !== "ArrowFunctionExpression" ||
          uses?.type !== "ArrayExpression"
        ) {
          return;
        }
        if (!isFunction(effect.body)) return;
        const called = new Set(nodesIn(context, effect.body).map((each) => calleeName(each)));
        const shared = uses.elements.flatMap((each) =>
          each?.type === "Identifier" && called.has(each.name) ? [each.name] : [],
        );
        const paired = nodesIn(context, owner, { nested: false }).some(
          (each) =>
            each.type === "CallExpression" &&
            calleeName(each) === "useLayoutEffect" &&
            shared.some((name) => names(context, each, name)),
        );
        if (paired) context.report({ node, messageId: "late" });
      },
    };
  },
});
