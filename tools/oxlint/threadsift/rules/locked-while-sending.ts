import { defineRule } from "@oxlint/plugins";

const FIELDS = new Set(["input", "select", "textarea"]);

export const lockedWhileSendingRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description: "Require a form field to say when it is locked.",
    },
    messages: {
      open: "A required field belongs to a form that is sent, and what the owner types during the send is lost when the answer clears it. Set readOnly or disabled from the sending state (useSending in web/src/base/sending-context.ts).",
    },
  },
  createOnce(context) {
    return {
      JSXOpeningElement(node) {
        if (node.name.type !== "JSXIdentifier" || !FIELDS.has(node.name.name)) return;

        const given = new Set(
          node.attributes.flatMap((attribute) =>
            attribute.type === "JSXAttribute" && attribute.name.type === "JSXIdentifier"
              ? [attribute.name.name]
              : [],
          ),
        );

        if (
          given.has("required") &&
          given.has("onChange") &&
          !["readOnly", "disabled", "aria-disabled"].some((name) => given.has(name))
        ) {
          context.report({ node, messageId: "open" });
        }
      },
    };
  },
});
