import { defineRule } from "@oxlint/plugins";
import type { Context } from "@oxlint/plugins";

import type { Node } from "../shared/react-code.ts";
import { calleeName, globalPathOf, valueOf } from "../shared/react-code.ts";

const PAGE = /^(?:location(?:\.href)?|document\.(?:URL|baseURI|documentURI))$/u;

function isPage(context: Context, node: Node): boolean {
  const value = valueOf(context, node);
  const [given] = value.type === "NewExpression" ? value.arguments : [];

  return (
    globalPathOf(context, node) === "location" ||
    (value.type === "NewExpression" &&
      given !== undefined &&
      globalPathOf(context, value.callee) === "URL" &&
      PAGE.test(globalPathOf(context, given)))
  );
}

function isNormalized(node: Node): boolean {
  return node.parent !== null && calleeName(node.parent) === "withoutTrailingSlash";
}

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
        const { property } = node;
        const name =
          property.type === "Identifier" && !node.computed
            ? property.name
            : property.type === "Literal"
              ? property.value
              : null;

        if (name === "pathname" && isPage(context, node.object) && !isNormalized(node)) {
          context.report({ node, messageId: "raw" });
        }
      },
      VariableDeclarator(node) {
        const takes =
          node.id.type === "ObjectPattern" &&
          node.id.properties.some(
            (each) =>
              each.type === "Property" &&
              each.key.type === "Identifier" &&
              each.key.name === "pathname",
          );

        if (takes && node.init !== null && isPage(context, node.init)) {
          context.report({ node, messageId: "raw" });
        }
      },
    };
  },
});
