import { defineRule } from "@oxlint/plugins";
import type { Context } from "@oxlint/plugins";

import type { Node } from "../shared/react-code.ts";
import { calleeName, functionAround, nodesIn, variableOf } from "../shared/react-code.ts";

function comesFromSet(context: Context, value: Node): boolean {
  const mapped = functionAround(value)?.parent;

  if (mapped?.type !== "CallExpression" || calleeName(mapped) !== "map") return false;

  const list = mapped.callee.type === "MemberExpression" ? mapped.callee.object : null;
  const definition = list === null ? undefined : variableOf(context, list)?.defs[0]?.node;

  return (
    definition?.type === "VariableDeclarator" &&
    definition.init !== null &&
    nodesIn(context, definition.init, { nested: false }).some(
      (node) =>
        node.type === "NewExpression" &&
        node.callee.type === "Identifier" &&
        node.callee.name === "Set",
    )
  );
}

export const noTextKeyRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description: "Refuse a displayed text as the React key of its element.",
    },
    messages: {
      repeats:
        "Two equal texts give two elements one key, and React then mixes them up. Key the element by an id, or map keyed(texts) (web/src/base/keyed.ts), which counts the repeats.",
    },
  },
  createOnce(context) {
    return {
      JSXElement(element) {
        const key = element.openingElement.attributes.find(
          (attribute) => attribute.type === "JSXAttribute" && attribute.name.name === "key",
        );
        const value =
          key?.type === "JSXAttribute" && key.value?.type === "JSXExpressionContainer"
            ? key.value.expression
            : null;
        if (value?.type !== "Identifier") return;
        const shown = element.children.some(
          (child) =>
            child.type === "JSXExpressionContainer" &&
            child.expression.type === "Identifier" &&
            child.expression.name === value.name,
        );
        if (shown && !comesFromSet(context, value)) {
          context.report({ node: element.openingElement, messageId: "repeats" });
        }
      },
    };
  },
});
