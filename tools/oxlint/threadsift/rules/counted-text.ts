import { defineRule } from "@oxlint/plugins";
import type { ESTree } from "@oxlint/plugins";

import { countIn, excludesOne, mayBeOne, pluralAfter } from "../shared/counts.ts";
import { bare, entriesOf, memberName, textOf } from "../shared/values.ts";

const SLOT = /(?<!\bof )\{(\w+)\}/gu;

function textAfter(children: ReadonlyArray<ESTree.JSXChild>, index: number): string {
  const [next, beyond] = children.slice(index + 1, index + 3);

  if (next?.type === "JSXText") return next.value.replace(/^[^\S\n]+/u, " ");

  return next?.type === "JSXExpressionContainer" &&
    next.expression.type === "Literal" &&
    next.expression.value === " " &&
    beyond?.type === "JSXText"
    ? ` ${beyond.value.trimStart()}`
    : "";
}

export const countedTextRule = defineRule({
  meta: {
    type: "problem",
    docs: { description: "A text with a counted noun has a singular form too." },
    messages: {
      plural:
        'At 1 this text reads "1 {{noun}}". Give it a singular and a plural template and fill them through plural(count, one, many, values) of web/src/base/plural.ts.',
    },
  },
  createOnce(context) {
    const check = (node: ESTree.Node, counted: ESTree.Node, after: string): void => {
      const noun = pluralAfter(after);

      if (noun !== null && !excludesOne(context, node, counted)) {
        context.report({ node, messageId: "plural", data: { noun } });
      }
    };

    return {
      BinaryExpression(node) {
        if (node.operator !== "+") return;

        const { left, right } = node;
        const before =
          left.type === "BinaryExpression" && left.operator === "+" ? left.right : left;
        const counted = countIn(context, before);

        if (counted !== null) check(node, counted, textOf(context, right) ?? "");
      },
      CallExpression(node) {
        const [template, given] = node.arguments;

        if (
          node.callee.type === "MemberExpression" &&
          /^replace(?:All)?$/u.test(memberName(node.callee) ?? "") &&
          template !== undefined &&
          given !== undefined
        ) {
          const slot = textOf(context, template);
          const text = textOf(context, node.callee.object);

          if (slot !== null && text?.includes(slot) === true && mayBeOne(context, given)) {
            check(node, given, text.slice(text.indexOf(slot) + slot.length));
          }
        }

        if (node.callee.type !== "Identifier" || template === undefined || given === undefined) {
          return;
        }

        const values = bare(given);
        const text = values.type === "ObjectExpression" ? textOf(context, template) : null;

        if (values.type !== "ObjectExpression" || text === null) return;

        for (const found of text.matchAll(SLOT)) {
          const value = entriesOf(values).get(found[1] ?? "");

          if (value !== undefined && mayBeOne(context, value)) {
            check(node, value, text.slice(found.index + found[0].length));
          }
        }
      },
      TemplateLiteral(node) {
        node.expressions.forEach((expression, index) => {
          const counted = countIn(context, expression);

          if (counted !== null && !/\bof $/u.test(node.quasis[index]?.value.cooked ?? "")) {
            check(node, counted, node.quasis[index + 1]?.value.cooked ?? "");
          }
        });
      },
      JSXElement(node) {
        node.children.forEach((child, index) => {
          if (child.type !== "JSXExpressionContainer") return;

          const counted = countIn(context, child.expression);

          if (counted !== null) check(child, counted, textAfter(node.children, index));
        });
      },
    };
  },
});
