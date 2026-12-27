import { defineRule } from "@oxlint/plugins";
import type { ESTree } from "@oxlint/plugins";

import { isBlank, tagOf } from "../shared/jsx.ts";

function holdsCode(child: ESTree.JSXChild): boolean {
  return isBlank(child) || (child.type === "JSXElement" && tagOf(child) === "code");
}

export const codeInPreRule = defineRule({
  meta: {
    type: "problem",
    docs: { description: "A <pre> holds its command or program in a <code>." },
    messages: {
      code: "A <pre> alone only keeps the line breaks. Wrap its content in <code>, so assistive technology knows it is a command or program text.",
    },
  },
  createOnce(context) {
    return {
      JSXElement(node) {
        if (tagOf(node) === "pre" && !node.children.every((child) => holdsCode(child))) {
          context.report({ node: node.openingElement, messageId: "code" });
        }
      },
    };
  },
});
