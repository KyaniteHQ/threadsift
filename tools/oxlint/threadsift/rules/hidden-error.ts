import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree } from "@oxlint/plugins";

import { definitionOf } from "../shared/bindings.ts";

function dropsError(property: ESTree.ObjectExpression["properties"][number]): boolean {
  return (
    property.type === "Property" &&
    property.key.type === "Identifier" &&
    property.key.name === "error" &&
    property.value.type === "Literal" &&
    property.value.value === null
  );
}

function isKeptState(context: Context, copied: ESTree.Expression): boolean {
  if (copied.type === "MemberExpression") return true;

  return copied.type === "Identifier" && definitionOf(context, copied)?.type === "Variable";
}

export const hiddenErrorRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Refuse a copy of a state that a component shows without its error: another action can set that error, and the press then seems to do nothing.",
    },
    messages: {
      hidden:
        "The state holds an error here and the screen does not show it, so a refused press looks like nothing happened. Clear the error in the state when it no longer applies, and pass the state on as it is.",
    },
    schema: [],
  },
  createOnce(context) {
    return {
      ObjectExpression(copy) {
        if (copy.parent.type === "CallExpression" || !copy.properties.some(dropsError)) return;

        const copies = copy.properties.some(
          (property) =>
            property.type === "SpreadElement" && isKeptState(context, property.argument),
        );

        if (copies) context.report({ node: copy, messageId: "hidden" });
      },
    };
  },
});
