import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree } from "@oxlint/plugins";

import { constantOf, propertyOf, valueAt } from "../shared/constants.ts";

const LISTS = new Set<unknown>(["menu", "ol", "ul"]);
const NOTHING = new Set<unknown>(["", "undefined", null]);

const isList = (node: ESTree.Node): boolean =>
  node.type === "ConditionalExpression"
    ? isList(node.consequent) || isList(node.alternate)
    : node.type === "Literal" && LISTS.has(node.value);

const isNothing = (node: ESTree.Node) =>
  (node.type === "Literal" && NOTHING.has(node.value)) ||
  (node.type === "Identifier" && NOTHING.has(node.name));

function rendersList(context: Context, { name }: ESTree.JSXOpeningElement): boolean {
  if (name.type !== "JSXIdentifier") return false;

  if (LISTS.has(name.name)) return true;

  const value = valueAt(context, name, name.name);

  return value !== null && isList(constantOf(context, value));
}

function attributeOf(element: ESTree.JSXOpeningElement, name: string) {
  return element.attributes.find(
    (each) =>
      each.type === "JSXAttribute" && each.name.type === "JSXIdentifier" && each.name.name === name,
  );
}

function hasValue(element: ESTree.JSXOpeningElement, name: string): boolean {
  const attribute = attributeOf(element, name);

  if (attribute?.type !== "JSXAttribute" || attribute.value === null) return false;

  const { value } = attribute;

  return !isNothing(value.type === "JSXExpressionContainer" ? value.expression : value);
}

function isHidden(node: ESTree.Node | null): boolean {
  if (node === null) return false;

  if (node.type !== "JSXElement") return isHidden(node.parent);

  const attribute = attributeOf(node.openingElement, "aria-hidden");
  const value = attribute?.type === "JSXAttribute" ? attribute.value : undefined;

  return (
    value === null ||
    (value?.type === "Literal" && value.value === "true") ||
    (value?.type === "JSXExpressionContainer" &&
      value.expression.type === "Literal" &&
      value.expression.value === true) ||
    isHidden(node.parent)
  );
}

function givesRole(properties: ESTree.Node | undefined): boolean {
  return (
    properties?.type === "ObjectExpression" &&
    properties.properties.some(
      (property) =>
        property.type === "Property" &&
        property.key.type === "Identifier" &&
        property.key.name === "role" &&
        !isNothing(property.value),
    )
  );
}

export const listRoleRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        'Ask for role="list" on every list, because Safari takes the list away from a screen reader once CSS removes its markers.',
    },
    messages: {
      role: 'Add role="list" to this list. The app\'s CSS removes list markers, and Safari then stops telling a screen reader that this is a list and how long it is.',
    },
  },
  createOnce(context) {
    return {
      JSXOpeningElement(node) {
        if (rendersList(context, node) && !hasValue(node, "role") && !isHidden(node.parent)) {
          context.report({ node, messageId: "role" });
        }
      },
      CallExpression(node) {
        const [type, properties] = node.arguments;
        const name = node.callee.type === "Identifier" ? node.callee.name : propertyOf(node.callee);

        if (
          name === "createElement" &&
          type !== undefined &&
          isList(constantOf(context, type)) &&
          !givesRole(properties)
        ) {
          context.report({ node, messageId: "role" });
        }
      },
    };
  },
});
