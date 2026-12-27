import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree } from "@oxlint/plugins";

import { attributeOf, branchesOf, expressionOf, isBlank, tagOf } from "../shared/jsx.ts";
import type { FunctionNode } from "../shared/jsx.ts";
import { bare, functionNamed, memberName, valueOf } from "../shared/values.ts";

const FLOW = new Set([
  "article",
  "aside",
  "dd",
  "details",
  "div",
  "fieldset",
  "figcaption",
  "figure",
  "footer",
  "header",
  "li",
  "main",
  "p",
  "section",
  "span",
  "td",
]);
const ONE_NAME = /^(?:a|button|h[1-6]|label|legend|option|summary)$|(?:Link|Button)$/u;
const VALUE = new Set([
  "a",
  "b",
  "bdi",
  "code",
  "em",
  "kbd",
  "mark",
  "small",
  "span",
  "strong",
  "time",
]);
const PLAIN_ROLES = new Set(["generic", "group", "none", "presentation", "region"]);
const PIECES = /\.split(?:Text)?\(|\b\w*(?:part|piece|segment|word|char|run|chunk)s?\b/iu;
const MANY_LINKS = 3;

function literalOf(element: ESTree.JSXElement, name: string): string | null {
  const attribute = attributeOf(element, name);

  if (attribute === null) return null;

  const value = expressionOf(attribute);

  return value === null ? "true" : value.type === "Literal" ? String(value.value) : "";
}

function isPlainBox(element: ESTree.JSXElement): boolean {
  if (!FLOW.has(tagOf(element) ?? "")) return false;

  const role = literalOf(element, "role");

  if (role !== null && !PLAIN_ROLES.has(role)) return false;

  let at: ESTree.Node | null = element;

  while (at !== null) {
    if (
      at.type === "JSXElement" &&
      (literalOf(at, "aria-hidden") === "true" || ONE_NAME.test(tagOf(at) ?? ""))
    ) {
      return false;
    }

    at = at.parent;
  }

  return true;
}

function isLink(node: ESTree.Node): boolean {
  return node.type === "JSXElement" && /^a$|Link$/u.test(tagOf(node) ?? "");
}

function isInProse(element: ESTree.JSXElement): boolean {
  const from = element.children.findIndex((child) => isLink(child));
  const to = element.children.findLastIndex((child) => isLink(child));

  return element.children
    .slice(from, to)
    .some((child) => child.type === "JSXText" && /\p{L}{2}/u.test(child.value));
}

function returnedBy(render: FunctionNode): Array<ESTree.Node> {
  const { body } = render;

  if (body === null) return [];

  if (body.type !== "BlockStatement") return [bare(body)];

  return body.body.flatMap((statement) =>
    statement.type === "ReturnStatement" && statement.argument !== null
      ? [bare(statement.argument)]
      : [],
  );
}

function repeatsValues(context: Context, node: ESTree.Node): boolean {
  const at = valueOf(context, node);

  if (at.type === "ConditionalExpression" || at.type === "LogicalExpression") {
    return branchesOf(at).some((branch) => repeatsValues(context, branch));
  }

  if (at.type !== "CallExpression" || at.callee.type !== "MemberExpression") return false;

  const [render] = at.arguments;

  if (memberName(at.callee) !== "map" || render === undefined) return false;

  const renders = functionNamed(context, render);

  if (renders === null || PIECES.test(context.sourceCode.getText(at.callee.object))) {
    return false;
  }

  const shown = returnedBy(renders);

  return (
    shown.length > 0 &&
    shown.every(
      (each) =>
        isLink(each) ||
        (each.type === "JSXElement" &&
          VALUE.has(tagOf(each) ?? "") &&
          literalOf(each, "role") === null &&
          literalOf(each, "aria-hidden") !== "true"),
    )
  );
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

        if (links >= MANY_LINKS && isPlainBox(node) && !isInProse(node)) {
          context.report({
            node: node.openingElement,
            messageId: "links",
            data: { count: String(links) },
          });
        }
      },
      JSXExpressionContainer(node) {
        const { expression, parent } = node;

        if (
          parent.type === "JSXElement" &&
          expression.type !== "JSXEmptyExpression" &&
          parent.children.every((child) => child === node || isBlank(child)) &&
          isPlainBox(parent) &&
          repeatsValues(context, expression)
        ) {
          context.report({ node: parent.openingElement, messageId: "values" });
        }
      },
    };
  },
});
