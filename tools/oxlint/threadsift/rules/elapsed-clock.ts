import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree } from "@oxlint/plugins";

import { definitionOf } from "../shared/bindings.ts";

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

function isDate(node: ESTree.Node): boolean {
  return node.type === "Identifier" && node.name === "Date";
}

function isCurrentDate(node: ESTree.Node): boolean {
  return node.type === "NewExpression" && isDate(node.callee) && node.arguments.length === 0;
}

function constantOf(context: Context, node: ESTree.Node): ESTree.Node {
  if (node.type !== "Identifier") return node;

  const { node: held, parent } = definitionOf(context, node) ?? {};

  return held?.type === "VariableDeclarator" &&
    held.id.type === "Identifier" &&
    held.init !== null &&
    parent?.type === "VariableDeclaration" &&
    parent.kind === "const"
    ? held.init
    : node;
}

function isDateNow(node: ESTree.Node): boolean {
  return (
    node.type === "MemberExpression" &&
    isDate(node.object) &&
    node.property.type === "Identifier" &&
    node.property.name === "now"
  );
}

function readsWallClock(context: Context, operand: ESTree.Node): boolean {
  const read = constantOf(context, operand);

  if (read.type !== "CallExpression") return isCurrentDate(read);
  if (isDateNow(constantOf(context, read.callee))) return true;

  const { callee } = read;

  return (
    callee.type === "MemberExpression" &&
    isCurrentDate(callee.object) &&
    callee.property.type === "Identifier" &&
    /^(?:getTime|valueOf)$/u.test(callee.property.name)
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
        const read = parts.find((part) => readsWallClock(context, part));
        const name =
          parts
            .map((part) => (part === read ? null : heldName(part)))
            .find((held) => held !== null) ?? measuredAs(parent);

        if (name !== null && read !== undefined) {
          context.report({ node, messageId: "wallClock", data: { name } });
        }
      },
    };
  },
});
