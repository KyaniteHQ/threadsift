import { defineRule } from "@oxlint/plugins";
import type { ESTree } from "@oxlint/plugins";

import { attributeOf, isBlank, isIntrinsic, tagOf } from "../shared/jsx.ts";

const INLINE = new Set([
  "abbr",
  "b",
  "bdi",
  "bdo",
  "cite",
  "code",
  "em",
  "i",
  "kbd",
  "mark",
  "q",
  "s",
  "small",
  "span",
  "strong",
  "sub",
  "sup",
  "time",
]);
const CONTROLS = new Set(["button", "input", "select", "textarea"]);
const NAMED_BY_TEXT = new Set([
  "a",
  "button",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "label",
  "legend",
  "option",
  "summary",
]);

function textEdges(child: ESTree.JSXElement): ReadonlyArray<ESTree.JSXChild> {
  const filled = child.children.filter((each) => !isBlank(each));
  const [first] = filled;
  const last = filled.at(-1);

  return first === undefined || last === undefined ? [] : [first, last];
}

function holdsText(child: ESTree.JSXElement): boolean {
  return child.children.some((each) => {
    if (each.type === "JSXText") return each.value.trim() !== "";

    if (each.type === "JSXExpressionContainer") return true;

    return each.type === "JSXElement" && !CONTROLS.has(tagOf(each) ?? "") && holdsText(each);
  });
}

function endsApart(child: ESTree.JSXElement): boolean {
  const last = textEdges(child)[1];

  return last?.type === "JSXText" && /\s$/u.test(last.value);
}

function startsApart(child: ESTree.JSXElement): boolean {
  const [first] = textEdges(child);

  return first?.type === "JSXText" && /^[\s\p{P}]/u.test(first.value);
}

function isInlineText(child: ESTree.JSXChild | undefined): child is ESTree.JSXElement {
  return (
    child?.type === "JSXElement" &&
    INLINE.has(tagOf(child) ?? "") &&
    attributeOf(child, "aria-hidden") === null &&
    holdsText(child)
  );
}

function takesItsNameFromText(element: ESTree.JSXElement): boolean {
  let at: ESTree.Node | null = element;

  while (at !== null) {
    if (at.type === "JSXElement") {
      const tag = tagOf(at) ?? "";

      if (NAMED_BY_TEXT.has(tag) || /(?:Link|Button)$/u.test(tag)) return true;

      if (!isIntrinsic(at)) return false;
    }

    at = at.parent;
  }

  return false;
}

export const noGluedTextRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Two inline elements in the name of a control are apart, because JSX drops a line break between them.",
    },
    messages: {
      glued:
        'JSX drops the line break between these two elements, so the accessible name joins their texts into one word, such as "Unread100". Put {" "} between them.',
    },
  },
  createOnce(context) {
    return {
      JSXElement(node) {
        const { children } = node;

        children.forEach((child, index) => {
          if (!isInlineText(child)) return;

          const gap = children[index + 1];
          const next =
            gap?.type === "JSXText" && gap.value.trim() === "" && gap.value.includes("\n")
              ? children[index + 2]
              : gap;

          if (
            isInlineText(next) &&
            !endsApart(child) &&
            !startsApart(next) &&
            takesItsNameFromText(node)
          ) {
            context.report({ node: next.openingElement, messageId: "glued" });
          }
        });
      },
    };
  },
});
