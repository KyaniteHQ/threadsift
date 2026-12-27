import { defineRule } from "@oxlint/plugins";
import type { Context } from "@oxlint/plugins";

import type { Node } from "../shared/react-code.ts";
import {
  calleeName,
  cleanupOf,
  functionAround,
  functionOf,
  literalOf,
  nodesIn,
  pathOf,
  reached,
  variableOf,
} from "../shared/react-code.ts";

const TOUCHES = /^(?:(?:set|remove|toggle)(?:Attribute|Property)|add|remove|toggle)$/u;

function touchedBy(context: Context, node: Node): string | null {
  if (node.type === "AssignmentExpression") return pathOf(context, node.left);

  if (node.type === "UnaryExpression" && node.operator === "delete") {
    return pathOf(context, node.argument);
  }

  if (node.type !== "CallExpression") return null;

  if (node.callee.type === "MemberExpression") {
    const object = pathOf(context, node.callee.object);
    const name = literalOf(context, node.arguments[0]);

    return object !== null && typeof name === "string" && TOUCHES.test(calleeName(node) ?? "")
      ? object + ":" + name
      : null;
  }

  const definition = variableOf(context, node.callee)?.defs[0];

  return node.callee.type === "Identifier" &&
    definition !== undefined &&
    definition.type !== "ImportBinding" &&
    functionOf(context, node.callee) === null
    ? node.callee.name
    : null;
}

function touches(context: Context, root: Node): ReadonlySet<string> {
  return new Set(reached(context, [root]).flatMap((node) => touchedBy(context, node) ?? []));
}

export const pairedLayoutCleanupRule = defineRule({
  meta: {
    type: "problem",
    docs: { description: "Refuse to undo in a passive effect what a layout effect did." },
    messages: {
      late: "A passive cleanup runs after the next layout effect, so it undoes what the new one just set. Undo it in the cleanup of the layout effect itself.",
    },
  },
  createOnce(context) {
    return {
      CallExpression(node) {
        const effect = calleeName(node) === "useEffect" ? node.arguments[0] : undefined;
        const run = functionOf(context, effect);
        const cleanup = run === null ? null : cleanupOf(context, run);
        const owner = functionAround(node);

        if (cleanup === null || owner === null) return;

        const undone = touches(context, cleanup);
        const paired = nodesIn(context, owner, { nested: false }).some((each) => {
          if (each.type !== "CallExpression" || calleeName(each) !== "useLayoutEffect") {
            return false;
          }

          const [layout, uses] = each.arguments;
          const once = uses?.type === "ArrayExpression" && uses.elements.length === 0;
          const done = functionOf(context, layout);

          return (
            !once && done !== null && [...touches(context, done)].some((name) => undone.has(name))
          );
        });

        if (paired) context.report({ node, messageId: "late" });
      },
    };
  },
});
