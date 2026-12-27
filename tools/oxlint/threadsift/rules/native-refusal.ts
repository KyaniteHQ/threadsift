import { defineRule } from "@oxlint/plugins";

import { attributeOf, expressionOf, tagOf } from "../shared/jsx.ts";

const FIELDS = new Set(["input", "select", "textarea"]);
const LIMITS = ["required", "pattern", "min", "max", "step", "minLength"];

export const nativeRefusalRule = defineRule({
  meta: {
    type: "problem",
    docs: { description: "A field that the browser can refuse shows and says the refusal." },
    messages: {
      refusal:
        "The browser refuses this field by its {{limit}} before the form is sent, and nothing sets aria-invalid or shows a reason then. Take the refusal in onInvalid, as FormField does, or use FormField.",
    },
  },
  createOnce(context) {
    return {
      JSXElement(node) {
        if (!FIELDS.has(tagOf(node) ?? "") || attributeOf(node, "onInvalid") !== null) return;

        const limit = LIMITS.find((name) => {
          const attribute = attributeOf(node, name);
          const value = expressionOf(attribute);

          return attribute !== null && !(value?.type === "Literal" && value.value === false);
        });

        if (limit !== undefined) {
          context.report({ node: node.openingElement, messageId: "refusal", data: { limit } });
        }
      },
    };
  },
});
