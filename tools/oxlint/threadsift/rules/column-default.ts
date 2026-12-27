import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree } from "@oxlint/plugins";

import { methodOf, nameOfKey, sourceOf } from "../shared/const-source.ts";

const TEXT = new Set(["text", "varchar", "char"]);

const NUMBERS = new Set(["integer", "real", "numeric"]);

const DEFAULTS = new Set(["default", "$default", "$defaultFn"]);

const EMPTY = new Set<unknown>(["", "{}", "[]"]);

const ZERO_OR_ONE = 1;

const SCALES = new Set(["*", "+", "**", "/"]);

function numberOf(context: Context, value: ESTree.Node): number | null {
  const made = sourceOf(context, value);

  if (made.type === "Literal") return typeof made.value === "number" ? made.value : null;
  if (made.type === "UnaryExpression") return made.operator === "-" ? -1 : null;
  if (made.type === "ArrowFunctionExpression") return numberOf(context, made.body);

  if (made.type === "TaggedTemplateExpression") {
    const text = made.quasi.quasis.map(({ value: part }) => part.raw).join("?");

    return text.trim() === "" || Number.isNaN(Number(text)) ? null : Number(text);
  }

  if (made.type !== "BinaryExpression" || !SCALES.has(made.operator)) return null;

  const sides = [made.left, made.right].map((side) => numberOf(context, side));

  return sides.includes(null) ? null : Number.POSITIVE_INFINITY;
}

function columnOf(context: Context, expression: ESTree.Node): ESTree.CallExpression | null {
  const made = sourceOf(context, expression);

  if (made.type !== "CallExpression") return null;
  if (made.callee.type === "MemberExpression") return columnOf(context, made.callee.object);

  return made;
}

function listsValues({ arguments: args }: ESTree.CallExpression): boolean {
  return args.some(
    (options) =>
      options.type === "ObjectExpression" &&
      options.properties.some(
        (property) => property.type === "Property" && nameOfKey(property.key) === "enum",
      ),
  );
}

export const columnDefaultRule = defineRule({
  meta: {
    type: "problem",
    docs: { description: "Refuse a default of a column that makes a choice for the writer." },
    messages: {
      second:
        "This default is a second place that decides the value, and it drifts from the one the code writes. An insert that forgets the column then stores a choice nobody made. Drop the default, so that each insert must give the value.",
    },
  },
  createOnce(context) {
    const chooses = (column: ESTree.CallExpression, value: ESTree.Node | undefined): boolean => {
      const made = value === undefined ? null : sourceOf(context, value);
      const chosen = made?.type === "Literal" ? made.value : undefined;
      const kind = column.callee.type === "Identifier" ? column.callee.name : "";

      if (TEXT.has(kind)) return !listsValues(column) && !EMPTY.has(chosen);

      const number = value === undefined ? null : numberOf(context, value);

      return NUMBERS.has(kind) && number !== null && (number < 0 || number > ZERO_OR_ONE);
    };

    return {
      CallExpression(node) {
        if (node.callee.type !== "MemberExpression" || !DEFAULTS.has(methodOf(node) ?? "")) return;

        const column = columnOf(context, node.callee.object);

        if (column !== null && chooses(column, node.arguments[0])) {
          context.report({ node, messageId: "second" });
        }
      },
    };
  },
});
