import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree } from "@oxlint/plugins";

import { tagOf } from "../shared/jsx.ts";
import { textOf } from "../shared/values.ts";

const ENVIRONMENT =
  /\b[A-Z][A-Z\d]*(?:_[A-Z\d]+)+\b|\benvironment\b|\bvariables?\b|(?:^|\W)\.env\b/u;
const RESTART = /\brestart(?:s|ed|ing)?\b/iu;
const HEADING_NAME = /(?:^(?:head|heading|title)|Head|Heading|Title|_HEAD|_HEADING|_TITLE)$/u;
const HEADING_TAG = /^h[1-6]$|(?:Heading|Title)$/u;
const SENTENCES = /[.!?][”’")]? +\p{Lu}.*[.!?]\s*$/su;

function shownBy(context: Context, node: ESTree.Node): string {
  if (node.type === "JSXText") return node.value;

  if (node.type === "JSXExpressionContainer") return textOf(context, node.expression) ?? "#";

  return node.type === "JSXElement" || node.type === "JSXFragment"
    ? node.children.map((child) => shownBy(context, child)).join("")
    : "";
}

function keepsOldValue(text: string): boolean {
  return RESTART.test(text) && ENVIRONMENT.test(text) && !/\b(?:recreat|redeploy)/iu.test(text);
}

export const interfaceTextRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "A heading is a short name, and no text asks for a restart to apply an environment variable.",
    },
    messages: {
      restart:
        "A restart keeps the old value of an environment variable. Say to recreate the container or deploy the Worker.",
      heading:
        "A screen reader lists a heading as one entry, so it holds a short name. Put the sentences in a paragraph under it.",
    },
  },
  createOnce(context) {
    function check(node: ESTree.Node): void {
      if (keepsOldValue(textOf(context, node) ?? "")) {
        context.report({ node, messageId: "restart" });
      }
    }

    function checkHeading(node: ESTree.Node): void {
      if (SENTENCES.test(textOf(context, node) ?? "")) {
        context.report({ node, messageId: "heading" });
      }
    }

    return {
      Literal: check,
      TemplateLiteral: check,
      JSXElement(node) {
        const spoken = shownBy(context, node).replaceAll(/\s+/gu, " ").trim();

        if (HEADING_TAG.test(tagOf(node) ?? "") && SENTENCES.test(spoken)) {
          context.report({ node: node.openingElement, messageId: "heading" });
        }

        const asksHere = node.children.some(
          (child) => child.type === "JSXText" && RESTART.test(child.value),
        );

        if (asksHere && keepsOldValue(spoken)) {
          context.report({ node: node.openingElement, messageId: "restart" });
        }
      },
      Property(node) {
        if (node.key.type === "Identifier" && HEADING_NAME.test(node.key.name)) {
          checkHeading(node.value);
        }
      },
      JSXAttribute(node) {
        if (
          node.name.type === "JSXIdentifier" &&
          HEADING_NAME.test(node.name.name) &&
          node.value !== null
        ) {
          checkHeading(
            node.value.type === "JSXExpressionContainer" ? node.value.expression : node.value,
          );
        }
      },
      VariableDeclarator(node) {
        if (
          node.id.type === "Identifier" &&
          HEADING_NAME.test(node.id.name) &&
          node.init !== null
        ) {
          checkHeading(node.init);
        }
      },
    };
  },
});
