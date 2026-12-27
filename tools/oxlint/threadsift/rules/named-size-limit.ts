import { defineRule } from "@oxlint/plugins";
import type { ESTree } from "@oxlint/plugins";

const BOUNDS = new Set(["max", "length", "min"]);

const SIZED = new Set(["string", "array"]);

function rootOf(expression: ESTree.Expression | ESTree.Super): string | null {
  if (expression.type !== "CallExpression" || expression.callee.type !== "MemberExpression") {
    return null;
  }

  const { object, property } = expression.callee;

  if (object.type === "Identifier" && object.name === "z") {
    return property.type === "Identifier" ? property.name : null;
  }

  return rootOf(object);
}

export const namedSizeLimitRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description: "Refuse a bare number as the size limit of a text or a list in a Zod schema.",
    },
    messages: {
      bare: "Give this size limit a name, and derive it from the limit it depends on. A number written here drifts from the longest value that the rest of the app makes or takes. Use the constant of the contract module that owns the value, or declare it there.",
    },
  },
  createOnce(context) {
    return {
      CallExpression(node) {
        const { callee, arguments: args } = node;
        const [bound] = args;

        if (
          callee.type === "MemberExpression" &&
          callee.property.type === "Identifier" &&
          BOUNDS.has(callee.property.name) &&
          bound?.type === "Literal" &&
          typeof bound.value === "number" &&
          bound.value > 1 &&
          SIZED.has(rootOf(callee.object) ?? "")
        ) {
          context.report({ node: bound, messageId: "bare" });
        }
      },
    };
  },
});
