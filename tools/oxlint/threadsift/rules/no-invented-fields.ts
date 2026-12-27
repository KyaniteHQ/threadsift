import { defineRule } from "@oxlint/plugins";

import type { Node } from "../shared/react-code.ts";

const BLANKS_MIN = 2;

function isBlank(node: Node): boolean {
  return (
    (node.type === "Literal" && (node.value === null || node.value === "")) ||
    (node.type === "ArrayExpression" && node.elements.length === 0)
  );
}

export const noInventedFieldsRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description: "Refuse to fill the fields a record came without with blanks.",
    },
    messages: {
      invented:
        "This gives {{fields}} blank values because the record under the spread may lack them, and the screen shows them as facts. Let the route that answers the record send every field.",
    },
  },
  createOnce(context) {
    return {
      ObjectExpression(node) {
        const last = node.properties.at(-1);
        const blanks = node.properties.flatMap((property) =>
          property.type === "Property" &&
          isBlank(property.value) &&
          property.key.type === "Identifier"
            ? [property.key.name]
            : [],
        );

        if (last?.type === "SpreadElement" && blanks.length >= BLANKS_MIN) {
          context.report({ node, messageId: "invented", data: { fields: blanks.join(", ") } });
        }
      },
    };
  },
});
