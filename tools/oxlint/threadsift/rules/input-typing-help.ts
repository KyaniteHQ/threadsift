import { defineRule } from "@oxlint/plugins";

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
        const set = new Map(
          element.attributes.flatMap((attribute) =>
            attribute.type === "JSXAttribute" && attribute.name.type === "JSXIdentifier"
              ? [[attribute.name.name, attribute.value] as const]
              : [],
          ),
        );
        const type = set.get("type");
        if (
          set.has("aria-hidden") ||
          (type?.type === "Literal" && !["text", "search", "url"].includes(type.value))
        ) {
          return;
        }
        const missing = ["spellCheck", "autoCapitalize", "autoCorrect"].filter(
          (name) => !set.has(name),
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
