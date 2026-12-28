import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree } from "@oxlint/plugins";

import { constantOf, propertyOf, valueAt } from "../shared/constants.ts";
import { entriesOf } from "../shared/values.ts";

const LISTS = new Set<unknown>(["menu", "ol", "ul"]);
const NOTHING = new Set<unknown>(["", "undefined", null]);
const MARKED = /^list-(?!none$|inside$|outside$|image-none$)/u;

const isList = (node: ESTree.Node): boolean =>
  node.type === "ConditionalExpression"
    ? isList(node.consequent) || isList(node.alternate)
    : node.type === "Literal" && LISTS.has(node.value);

function isNothing(context: Context, given: ESTree.Node): boolean {
  const node = constantOf(context, given);

  return (
    (node.type === "Literal" && NOTHING.has(node.value)) ||
    (node.type === "Identifier" && NOTHING.has(node.name))
  );
}

function keepsMarkers(context: Context, given: ESTree.Node): boolean {
  const node = constantOf(context, given);
  const names = (node.type === "Literal" ? String(node.value) : "").split(/\s+/u);

  return names.some((name) => MARKED.test(name)) && !names.includes("list-none");
}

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

function valueOf(element: ESTree.JSXOpeningElement, name: string): ESTree.Node | null {
  const attribute = attributeOf(element, name);
  const value = attribute?.type === "JSXAttribute" ? attribute.value : null;

  return value?.type === "JSXExpressionContainer" ? value.expression : value;
}

function isTold(context: Context, role: ESTree.Node | null, className: ESTree.Node | null) {
  return (
    (role !== null && !isNothing(context, role)) ||
    (className !== null && keepsMarkers(context, className))
  );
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

function givesRole(context: Context, properties: ESTree.Node | undefined): boolean {
  if (properties?.type !== "ObjectExpression") return false;

  const given = entriesOf(properties);

  return isTold(context, given.get("role") ?? null, given.get("className") ?? null);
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
        if (
          rendersList(context, node) &&
          !isTold(context, valueOf(node, "role"), valueOf(node, "className")) &&
          !isHidden(node.parent)
        ) {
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
          !givesRole(context, properties)
        ) {
          context.report({ node, messageId: "role" });
        }
      },
    };
  },
});
