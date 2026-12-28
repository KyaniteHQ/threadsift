import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree } from "@oxlint/plugins";
import { z } from "zod";

import { definitionOf } from "../shared/bindings.ts";
import { attributeOf, isFunction, isIntrinsic, tagOf } from "../shared/jsx.ts";
import { isReference, memberName, textOf } from "../shared/values.ts";

const OptionsSchema = z.object({ allowedOn: z.array(z.string()).default([]) });

function isDeclaredElement(context: Context, node: ESTree.IdentifierReference): boolean {
  const definition = definitionOf(context, node)?.node;
  const typed = new RegExp(String.raw`^${node.name}\??\s*:[^,]*\b(?:HTML|SVG)?\w*Element\b`, "u");

  if (definition?.type === "VariableDeclarator") {
    const made = definition.init === null ? "" : context.sourceCode.getText(definition.init);

    return (
      typed.test(context.sourceCode.getText(definition.id)) ||
      /\.(?:closest|createElement|getElementById|querySelector)\b[^.]*$/u.test(made)
    );
  }

  return (
    definition !== undefined &&
    isFunction(definition) &&
    definition.params.some((parameter) => typed.test(context.sourceCode.getText(parameter)))
  );
}

export const noHoverTitleRule = defineRule({
  meta: {
    type: "problem",
    docs: { description: "No text is only in a title, which opens for a mouse alone." },
    messages: {
      hover:
        "Only a mouse opens a title. Show the text on the page, or name an icon button with aria-label inside Tooltip of web/src/kit, which also opens on focus.",
    },
    schema: [z.toJSONSchema(OptionsSchema, { target: "draft-4", io: "input" })],
  },
  createOnce(context) {
    let allowed = new Set<string>();

    const isElement = (node: ESTree.Node): boolean =>
      /(?:button|element|node|link|badge|icon|row)$/iu.test(context.sourceCode.getText(node)) ||
      (isReference(node) && isDeclaredElement(context, node));

    return {
      before() {
        allowed = new Set(["iframe", ...OptionsSchema.parse(context.options[0] ?? {}).allowedOn]);
      },
      JSXElement(node) {
        const title = attributeOf(node, "title");

        if (title !== null && isIntrinsic(node) && !allowed.has(tagOf(node) ?? "")) {
          context.report({ node: title, messageId: "hover" });
        }
      },
      AssignmentExpression(node) {
        if (
          node.left.type === "MemberExpression" &&
          memberName(node.left) === "title" &&
          isElement(node.left.object)
        ) {
          context.report({ node, messageId: "hover" });
        }
      },
      CallExpression(node) {
        const [name] = node.arguments;

        if (
          node.callee.type === "MemberExpression" &&
          memberName(node.callee) === "setAttribute" &&
          name !== undefined &&
          textOf(context, name) === "title"
        ) {
          context.report({ node, messageId: "hover" });
        }
      },
    };
  },
});
