import { defineRule } from "@oxlint/plugins";

import { attributesOf, literalOf } from "../shared/react-code.ts";

const TYPED = new Set<unknown>(["search", "text", "url"]);

export const inputTypingHelpRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description: "Require a text input to say whether the phone may correct what is typed.",
    },
    messages: {
      silent:
        "This input does not set {{missing}}, so a phone may change what the owner types. Set spellCheck, autoCapitalize and autoCorrect: off for an address, a name, a key or a search, on for prose.",
    },
  },
  createOnce(context) {
    return {
      JSXOpeningElement(element) {
        if (element.name.type !== "JSXIdentifier" || element.name.name !== "input") return;

        const { given, open } = attributesOf(context, element);
        const type = literalOf(context, given.get("type"));
        const hidden =
          given.has("aria-hidden") && literalOf(context, given.get("aria-hidden")) !== false;

        if (open || hidden || (typeof type === "string" && !TYPED.has(type))) return;

        const missing = ["spellCheck", "autoCapitalize", "autoCorrect"].filter(
          (name) => !given.has(name),
        );

        if (missing.length > 0) {
          context.report({
            node: element,
            messageId: "silent",
            data: { missing: missing.join(", ") },
          });
        }
      },
    };
  },
});
