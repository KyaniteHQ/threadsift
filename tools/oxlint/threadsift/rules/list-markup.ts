import { defineRule } from "@oxlint/plugins";
import type { ESTree } from "@oxlint/plugins";

import { attributeOf, isFunction, isIntrinsic, tagOf } from "../shared/jsx.ts";
import type { FunctionNode } from "../shared/jsx.ts";

const BOX = new Set(["div", "span", "nav"]);
const VALUE = new Set(["span", "a", "bdi", "p", "b", "em", "strong"]);
const MANY_LINKS = 3;

function isBareBox(element: ESTree.JSXElement): boolean {
  return (
    BOX.has(tagOf(element) ?? "") && attributeOf(element, "role") === null && !isHidden(element)
  );
}

function isHidden(element: ESTree.Node): boolean {
  let at: ESTree.Node | null = element;

  while (at !== null) {
    if (at.type === "JSXElement" && attributeOf(at, "aria-hidden") !== null) return true;
    at = at.parent;
  }

  return false;
}

function isLink(child: ESTree.JSXChild): boolean {
  return child.type === "JSXElement" && /^a$|Link$/u.test(tagOf(child) ?? "");
}

function renderedBy(render: FunctionNode): ESTree.JSXElement | null {
  const { body } = render;

  if (body === null) return null;

  if (body.type === "JSXElement") return body;

  if (body.type !== "BlockStatement") return null;

  for (const statement of body.body) {
    if (statement.type === "ReturnStatement" && statement.argument?.type === "JSXElement") {
      return statement.argument;
    }
  }

  return null;
}

export const listMarkupRule = defineRule({
  meta: {
    type: "problem",
    docs: { description: "Repeated values and groups of links are a list." },
    messages: {
      values:
        'This box repeats one element per value, and assistive technology reads the values as one run of text. Use a <ul> with <li>, or role="list" and role="listitem", and give the list a name.',
      links:
        "A group of {{count}} links has no list and no landmark. Put it in a <nav> with a <ul>, one <li> per link.",
    },
  },
  createOnce(context) {
    return {
      JSXElement(node) {
        const links = node.children.filter((child) => isLink(child)).length;

        if (links >= MANY_LINKS && isBareBox(node)) {
          context.report({
            node: node.openingElement,
            messageId: "links",
            data: { count: String(links) },
          });
        }
      },
      CallExpression(node) {
        const { callee, parent } = node;
        const [render] = node.arguments;

        if (
          callee.type !== "MemberExpression" ||
          callee.property.type !== "Identifier" ||
          callee.property.name !== "map" ||
          render === undefined ||
          !isFunction(render) ||
          parent.type !== "JSXExpressionContainer" ||
          parent.parent.type !== "JSXElement"
        ) {
          return;
        }

        const box = parent.parent;
        const shown = renderedBy(render);

        if (
          shown !== null &&
          isBareBox(box) &&
          isIntrinsic(shown) &&
          VALUE.has(tagOf(shown) ?? "") &&
          attributeOf(shown, "role") === null &&
          attributeOf(shown, "aria-hidden") === null
        ) {
          context.report({ node: box.openingElement, messageId: "values" });
        }
      },
    };
  },
});
