import { defineRule } from "@oxlint/plugins";
import type { ESTree } from "@oxlint/plugins";

const MEASURES = new Set(["<", "<=", ">", ">=", "-"]);

const CONSTANT = /^[A-Z][A-Z\d_]*$/u;

const MEASUREMENT = /^(?:elapsed|duration)/iu;

function measuredAs(parent: ESTree.Node): string | null {
  return parent.type === "Property" &&
    parent.key.type === "Identifier" &&
    MEASUREMENT.test(parent.key.name)
    ? parent.key.name
    : null;
}

function operands(expression: ESTree.Node): ReadonlyArray<ESTree.Node> {
  if (expression.type === "ParenthesizedExpression") return operands(expression.expression);

  return expression.type === "BinaryExpression"
    ? [...operands(expression.left), ...operands(expression.right)]
    : [expression];
}

function readsWallClock(operand: ESTree.Node): boolean {
  return (
    operand.type === "CallExpression" &&
    operand.callee.type === "MemberExpression" &&
    operand.callee.object.type === "Identifier" &&
    operand.callee.object.name === "Date" &&
    operand.callee.property.type === "Identifier" &&
    operand.callee.property.name === "now"
  );
}

function heldName(operand: ESTree.Node): string | null {
  return operand.type === "Identifier" && !CONSTANT.test(operand.name) ? operand.name : null;
}

export const elapsedClockRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Refuse a wait or a deadline inside one process that is measured with Date.now(), which jumps when the clock is set.",
    },
    messages: {
      wallClock:
        "{{name}} is measured inside one process, and Date.now() jumps when the clock is set, so it can come out negative, at once or hours long. Take both moments from performance.now(), or use elapsedDeadline (src/core/contract/deadline.ts). Name a stored time through its row, as in row.updatedAt.",
    },
  },
  createOnce(context) {
    return {
      BinaryExpression(node) {
        const { parent } = node;

        if (parent.type === "BinaryExpression" && MEASURES.has(parent.operator)) return;
        if (!MEASURES.has(node.operator)) return;

        const parts = operands(node);
        const name =
          parts.map((part) => heldName(part)).find((held) => held !== null) ?? measuredAs(parent);

        if (name !== null && parts.some((part) => readsWallClock(part))) {
          context.report({ node, messageId: "wallClock", data: { name } });
        }
      },
    };
  },
});
