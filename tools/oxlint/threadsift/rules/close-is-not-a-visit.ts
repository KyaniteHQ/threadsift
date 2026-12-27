import { defineRule } from "@oxlint/plugins";
import type { Context } from "@oxlint/plugins";

import type { Node } from "../shared/react-code.ts";
import {
  calleeName,
  functionAround,
  nameOfFunction,
  names,
  variableOf,
} from "../shared/react-code.ts";

const CLOSES =
  /^(?:(?:on|handle|do|after)(?=[A-Z]))?(?:close|dismiss|goBack|openChange)(?:[A-Z]|$)/iu;
const DEPTH_MAX = 4;

type Around = NonNullable<ReturnType<typeof functionAround>>;

function placeName(node: Node | null | undefined): string | null {
  const place = node?.type === "JSXExpressionContainer" ? node.parent : node;

  if (place?.type === "JSXAttribute" && place.name.type === "JSXIdentifier") {
    return place.name.name;
  }

  return place?.type === "Property" && place.key.type === "Identifier" ? place.key.name : null;
}

function variableFor(context: Context, node: Around) {
  if (node.type !== "ArrowFunctionExpression" && node.id !== null) {
    return variableOf(context, node.id);
  }

  let holder: Node | null = node.parent;

  while (holder?.type === "CallExpression") holder = holder.parent;

  return holder?.type === "VariableDeclarator" ? variableOf(context, holder.id) : null;
}

function closes(context: Context, start: Node, depth = 0): boolean {
  for (let around = functionAround(start); around !== null; around = functionAround(around)) {
    if (
      [nameOfFunction(around), placeName(around.parent)].some((name) => CLOSES.test(name ?? ""))
    ) {
      return true;
    }

    const uses = variableFor(context, around)?.references ?? [];

    if (depth < DEPTH_MAX) {
      const used = uses.some(
        ({ identifier }) =>
          CLOSES.test(placeName(identifier.parent) ?? "") ||
          (identifier.parent?.type === "CallExpression" &&
            identifier.parent.callee === identifier &&
            closes(context, identifier, depth + 1)),
      );

      if (used) return true;
    }
  }

  return false;
}

export const closeIsNotAVisitRule = defineRule({
  meta: {
    type: "problem",
    docs: { description: "Refuse to push a history entry from a function that closes a view." },
    messages: {
      forward:
        "Closing through navigate adds a history entry, so the browser's Back button opens the closed view again. Go through leave (web/src/base/routing.ts), which returns to the entry that opened the view or replaces it.",
    },
  },
  createOnce(context) {
    return {
      CallExpression(node) {
        const name = calleeName(node);

        const replaces = node.arguments.some((each) => names(context, each, "replace"));

        if ((name === "navigate" || name === "pushState") && !replaces && closes(context, node)) {
          context.report({ node, messageId: "forward" });
        }
      },
    };
  },
});
