import { defineRule } from "@oxlint/plugins";
import type { ESTree } from "@oxlint/plugins";

import { attributeOf, isBlank, tagOf } from "../shared/jsx.ts";

const TYPED = new Set(["code", "kbd", "samp"]);

function holdsCode(child: ESTree.JSXChild): boolean {
  return isBlank(child) || (child.type === "JSXElement" && TYPED.has(tagOf(child) ?? ""));
}

export const codeInPreRule = defineRule({
  meta: {
    type: "problem",
    docs: { description: "A <pre> holds its command or program in a <code>." },
    messages: {
      code: "A <pre> alone only keeps the line breaks. Wrap a command or program in <code>, or output in <samp>, so assistive technology knows what it is. For prose with line breaks use a <p> with white-space: pre-wrap.",
    },
  },
  createOnce(context) {
    return {
      JSXElement(node) {
        if (
          tagOf(node) === "pre" &&
          (attributeOf(node, "children") !== null ||
            attributeOf(node, "dangerouslySetInnerHTML") !== null ||
            !node.children.every((child) => holdsCode(child)))
        ) {
          context.report({ node: node.openingElement, messageId: "code" });
        }
      },
    };
  },
});
