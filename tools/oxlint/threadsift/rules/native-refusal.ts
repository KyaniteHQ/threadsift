import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree } from "@oxlint/plugins";

import { attributeOf, expressionOf, tagOf } from "../shared/jsx.ts";
import { entriesOf, valueOf } from "../shared/values.ts";

const FIELDS = new Set(["input", "select", "textarea"]);
const LIMITS = ["required", "pattern", "min", "max", "step", "minLength"];
const CHECKED_TYPES = /^(?:email|url|number|date|datetime-local|month|time|week)$/u;

function isOff(attribute: ESTree.JSXAttribute): boolean {
  const value = expressionOf(attribute);

  return (
    (value?.type === "Literal" && (value.value === false || value.value === null)) ||
    (value?.type === "Identifier" && value.name === "undefined")
  );
}

function has(element: ESTree.JSXElement, name: string): boolean {
  const attribute = attributeOf(element, name);

  return attribute !== null && !isOff(attribute);
}

function spreadNames(context: Context, element: ESTree.JSXElement): Set<string> {
  return new Set(
    element.openingElement.attributes.flatMap((attribute) => {
      if (attribute.type !== "JSXSpreadAttribute") return [];

      const held = valueOf(context, attribute.argument);

      return held.type === "ObjectExpression" ? [...entriesOf(held).keys()] : [];
    }),
  );
}

function limitOf(context: Context, element: ESTree.JSXElement): string | null {
  const spread = spreadNames(context, element);
  const type = expressionOf(attributeOf(element, "type"));

  return (
    LIMITS.find((name) => has(element, name) || spread.has(name)) ??
    (type?.type === "Literal" && CHECKED_TYPES.test(String(type.value)) ? "type" : null)
  );
}

function isInUncheckedForm(element: ESTree.JSXElement): boolean {
  let at = element.parent;

  while (at.type !== "Program") {
    if (at.type === "JSXElement" && tagOf(at) === "form") return has(at, "noValidate");

    at = at.parent;
  }

  return false;
}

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
        if (!FIELDS.has(tagOf(node) ?? "") || has(node, "onInvalid")) return;
        if (spreadNames(context, node).has("onInvalid")) return;

        const limit = limitOf(context, node);

        if (limit !== null && !isInUncheckedForm(node)) {
          context.report({ node: node.openingElement, messageId: "refusal", data: { limit } });
        }
      },
    };
  },
});
