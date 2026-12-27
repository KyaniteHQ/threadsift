import { defineRule } from "@oxlint/plugins";

import { calledMethod, propertyOf } from "../shared/tree.ts";

export const boundEncryptionRule = defineRule({
  meta: {
    type: "problem",
    docs: { description: "Require additional data on every AES-GCM encryption." },
    messages: {
      unbound:
        "Without additionalData a sealed value opens in every place that holds one, so whoever can write a row can move a secret to another purpose. Bind it to its purpose, as seal does (src/core/kernel/sealed-secret.ts).",
    },
  },
  createOnce(context) {
    return {
      CallExpression(call) {
        const [algorithm] = call.arguments;

        if (calledMethod(call) !== "encrypt" || call.callee.type !== "MemberExpression") return;

        if (propertyOf(call.callee.object) !== "subtle" || algorithm === undefined) return;

        const bound =
          algorithm.type === "ObjectExpression" &&
          algorithm.properties.some(
            (property) =>
              property.type === "Property" &&
              property.key.type === "Identifier" &&
              property.key.name === "additionalData",
          );

        if (!bound) context.report({ node: call, messageId: "unbound" });
      },
    };
  },
});
