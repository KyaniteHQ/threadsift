import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree } from "@oxlint/plugins";

import { attributeOf, expressionOf, isBlank, isIntrinsic, tagOf } from "../shared/jsx.ts";
import { usesOf, valueOf } from "../shared/values.ts";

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
const NOT_TEXT =
  /(?:children|content|element|icon|mark|node|picture|slot|tip)$|^render|\.map$|^undefined$/iu;
const MAX_DEPTH = 4;

type Side = "end" | "start";
type Edge = "apart" | "nothing" | "text";

function isHidden(element: ESTree.JSXElement): boolean {
  const attribute = attributeOf(element, "aria-hidden");
  const value = expressionOf(attribute);

  return attribute !== null && !(value?.type === "Literal" && String(value.value) === "false");
}

function edgeOfString(text: string, side: Side): Edge {
  if (text === "") return "nothing";

  return (side === "end" ? /[\p{L}\p{N}]$/u : /^[\p{L}\p{N}]/u).test(text) ? "text" : "apart";
}

function edgeOfChildren(
  context: Context,
  children: ReadonlyArray<ESTree.JSXChild>,
  side: Side,
): Edge {
  const filled = children.filter((child) => !isBlank(child));
  const child = side === "end" ? filled.at(-1) : filled[0];

  if (child === undefined) return "nothing";

  return child.type === "JSXText"
    ? edgeOfString(child.value.replaceAll(/^\s*\n\s*|\s*\n\s*$/gu, ""), side)
    : edgeOf(context, child, side);
}

function shownBy(
  node: ESTree.ConditionalExpression | ESTree.LogicalExpression,
): Array<ESTree.Node> {
  if (node.type === "ConditionalExpression") return [node.consequent, node.alternate];

  return node.operator === "&&" ? [node.right] : [node.left, node.right];
}

function edgeOfValue(context: Context, node: ESTree.Node, side: Side, depth: number): Edge {
  const at = valueOf(context, node);

  if (depth > MAX_DEPTH) return "nothing";

  if (at.type === "JSXElement") return edgeOf(context, at, side);

  if (at.type === "Literal") {
    return typeof at.value === "string" || typeof at.value === "number"
      ? edgeOfString(String(at.value), side)
      : "nothing";
  }

  if (at.type === "TemplateLiteral") {
    const quasi = (side === "end" ? at.quasis.at(-1) : at.quasis[0])?.value.cooked ?? "";

    return quasi === "" ? "text" : edgeOfString(quasi, side);
  }

  if (at.type === "ConditionalExpression" || at.type === "LogicalExpression") {
    const edges = new Set(shownBy(at).map((each) => edgeOfValue(context, each, side, depth + 1)));

    if (edges.has("text")) return "text";

    return edges.has("apart") ? "apart" : "nothing";
  }

  const read = at.type === "CallExpression" ? at.callee : at;
  const isRead =
    at.type === "Identifier" || at.type === "MemberExpression" || at.type === "CallExpression";

  return isRead && !NOT_TEXT.test(context.sourceCode.getText(read)) ? "text" : "nothing";
}

function edgeOf(context: Context, child: ESTree.JSXChild, side: Side): Edge {
  if (child.type === "JSXElement") {
    return INLINE.has(tagOf(child) ?? "") && !isHidden(child)
      ? edgeOfChildren(context, child.children, side)
      : "nothing";
  }

  return child.type === "JSXExpressionContainer"
    ? edgeOfValue(context, child.expression, side, 0)
    : "nothing";
}

function edgeBesideBreak(context: Context, child: ESTree.JSXChild, side: Side): Edge {
  if (child.type !== "JSXText") return edgeOf(context, child, side);

  const breaks = side === "end" ? /\n\s*$/u : /^\s*\n/u;

  return breaks.test(child.value) ? edgeOfString(child.value.trim(), side) : "apart";
}

function takesItsNameFromText(context: Context, from: ESTree.Node, depth = 0): boolean {
  let at: ESTree.Node | null = from;

  while (at !== null) {
    if (at.type === "JSXElement") {
      const tag = tagOf(at) ?? "";

      if (NAMED_BY_TEXT.has(tag) || /(?:Link|Button)$/u.test(tag)) return true;

      if (!isIntrinsic(at)) return false;
    }

    if (at.type === "VariableDeclarator" && at.id.type === "Identifier" && depth < MAX_DEPTH) {
      return usesOf(context, at.id).some((use) => takesItsNameFromText(context, use, depth + 1));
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
        "Two texts in the name of a control are apart, because JSX drops a line break between them.",
    },
    messages: {
      glued:
        'Nothing stands between these two texts, because JSX drops a line break. The accessible name joins them into one word, such as "Unread100". Put {" "} between them.',
    },
  },
  createOnce(context) {
    const check = (node: ESTree.JSXElement | ESTree.JSXFragment): void => {
      const children = node.children.filter(
        (child) =>
          !(child.type === "JSXText" && /^\s*\n\s*$/u.test(child.value)) &&
          !(
            child.type === "JSXExpressionContainer" &&
            child.expression.type === "JSXEmptyExpression"
          ),
      );

      children.forEach((child, index) => {
        const next = children[index + 1];

        if (
          next !== undefined &&
          (child.type === "JSXElement" || next.type === "JSXElement") &&
          edgeBesideBreak(context, child, "end") === "text" &&
          edgeBesideBreak(context, next, "start") === "text" &&
          takesItsNameFromText(context, node)
        ) {
          context.report({ node: next, messageId: "glued" });
        }
      });
    };

    return { JSXElement: check, JSXFragment: check };
  },
});
