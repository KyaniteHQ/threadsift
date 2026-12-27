import { defineRule } from "@oxlint/plugins";
import type { ESTree } from "@oxlint/plugins";

function columnOf(expression: ESTree.Expression | ESTree.Super): ESTree.CallExpression | null {
  if (expression.type !== "CallExpression") return null;
  if (expression.callee.type === "MemberExpression") return columnOf(expression.callee.object);

  return expression.callee.type === "Identifier" && expression.callee.name === "text"
    ? expression
    : null;
}

const EMPTY = new Set<unknown>(["", "{}", "[]"]);

function isEmpty(value: ESTree.Node | undefined): boolean {
  return value?.type === "Literal" && EMPTY.has(value.value);
}

function listsValues({ arguments: [, options] }: ESTree.CallExpression): boolean {
  return (
    options?.type === "ObjectExpression" &&
    options.properties.some(
      (property) =>
        property.type === "Property" &&
        property.key.type === "Identifier" &&
        property.key.name === "enum",
    )
  );
}

export const columnDefaultRule = defineRule({
  meta: {
    type: "problem",
    docs: { description: "Refuse a default of a free text column that is not empty." },
    messages: {
      second:
        "This default is a second place that decides the value, and it drifts from the one the code writes. An insert that forgets the column then stores a choice nobody made. Drop the default, so that each insert must give the value.",
    },
  },
  createOnce(context) {
    return {
      CallExpression(node) {
        const { callee, arguments: args } = node;
        const [value] = args;

        if (
          callee.type !== "MemberExpression" ||
          callee.property.type !== "Identifier" ||
          callee.property.name !== "default"
        ) {
          return;
        }

        const column = columnOf(callee.object);

        if (column !== null && !listsValues(column) && !isEmpty(value)) {
          context.report({ node, messageId: "second" });
        }
      },
    };
  },
});
