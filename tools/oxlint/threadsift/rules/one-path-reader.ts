import { defineRule } from "@oxlint/plugins";

export const onePathReaderRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description: "Read the address of the page only through the function that normalizes it.",
    },
    messages: {
      raw: "The raw path still has a trailing slash and other spellings that match no route. Read it as pathOf(addressIn(window.location)) (web/src/base/address.ts).",
    },
  },
  createOnce(context) {
    return {
      MemberExpression(node) {
        const { object, property, parent } = node;
        if (node.computed || property.type !== "Identifier" || property.name !== "pathname") return;
        const page = object.type === "MemberExpression" ? object.property : object;
        const normalized =
          parent.type === "CallExpression" &&
          parent.callee.type === "Identifier" &&
          parent.callee.name === "withoutTrailingSlash";
        if (page.type === "Identifier" && page.name === "location" && !normalized) {
          context.report({ node, messageId: "raw" });
        }
      },
    };
  },
});
