import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree } from "@oxlint/plugins";

import type { Node } from "../shared/react-code.ts";
import { attributesOf, literalOf, nodesIn, spreadOut } from "../shared/react-code.ts";

const FIELDS = new Set(["input", "select", "textarea"]);
const UNTYPED = new Set<unknown>([
  "button",
  "checkbox",
  "file",
  "hidden",
  "radio",
  "reset",
  "submit",
]);
const SENDING = /busy|checking|pending|running|saving|sending|submitting|working/iu;

function tagOf({ name }: ESTree.JSXOpeningElement): string {
  return name.type === "JSXIdentifier" ? name.name : "";
}

function ancestorOf(element: Node, tag: string): ESTree.JSXElement | null {
  for (let at = element.parent?.parent ?? null; at !== null; at = at.parent) {
    if (at.type === "JSXElement" && tagOf(at.openingElement) === tag) return at;
  }

  return null;
}

function locks(context: Context, element: ESTree.JSXOpeningElement): boolean {
  const { given, open } = attributesOf(context, element);

  return (
    open ||
    ["readOnly", "disabled"].some(
      (name) => given.has(name) && literalOf(context, given.get(name)) !== false,
    )
  );
}

function tellsSending(context: Context, form: Node): boolean {
  return nodesIn(context, form).some((node) => {
    if (node.type !== "JSXOpeningElement" || !/^(?:button|[A-Z]\w*Button)$/u.test(tagOf(node))) {
      return false;
    }

    const { given } = attributesOf(context, node);

    return ["disabled", "aria-disabled", "aria-busy"].some((name) => {
      const value = given.get(name);

      return (
        value !== undefined &&
        value !== null &&
        spreadOut(context, value).some(
          (each) => each.type === "Identifier" && SENDING.test(each.name),
        )
      );
    });
  });
}

export const lockedWhileSendingRule = defineRule({
  meta: {
    type: "problem",
    docs: { description: "Require a form field to be locked while its form is sent." },
    messages: {
      open: "What the owner types here during the send is lost when the answer clears the form, and aria-disabled alone still takes text. Set readOnly or disabled from the sending state (useSending in web/src/base/sending-context.ts).",
    },
  },
  createOnce(context) {
    return {
      JSXOpeningElement(node) {
        if (!FIELDS.has(tagOf(node)) || locks(context, node)) return;

        const { given } = attributesOf(context, node);
        const fieldset = ancestorOf(node, "fieldset");
        const form = ancestorOf(node, "form");
        const typed = given.has("onChange") && !UNTYPED.has(literalOf(context, given.get("type")));

        if (!typed || (fieldset !== null && locks(context, fieldset.openingElement))) return;

        if (given.has("required") || (form !== null && tellsSending(context, form))) {
          context.report({ node, messageId: "open" });
        }
      },
    };
  },
});
