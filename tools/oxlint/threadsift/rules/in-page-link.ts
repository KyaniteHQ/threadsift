import { defineRule } from "@oxlint/plugins";

export const inPageLinkRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description: "Refuse a plain link that would load the whole app again.",
    },
    messages: {
      reloads:
        "A plain link inside the app loads the whole page again and drops its state. Use InternalLink (web/src/kit/InternalLink.tsx), or say that the link leaves the app with target or download.",
    },
  },
  createOnce(context) {
    return {
      JSXOpeningElement(element) {
        if (element.name.type !== "JSXIdentifier" || element.name.name !== "a") return;
        const attributes = new Set(
          element.attributes.flatMap((attribute) =>
            attribute.type === "JSXAttribute" && attribute.name.type === "JSXIdentifier"
              ? [attribute.name.name]
              : ["..."],
          ),
        );
        if (
          attributes.has("href") &&
          !["onClick", "target", "download", "..."].some((name) => attributes.has(name))
        ) {
          context.report({ node: element, messageId: "reloads" });
        }
      },
    };
  },
});
