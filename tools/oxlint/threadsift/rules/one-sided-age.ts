import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree } from "@oxlint/plugins";

import { definitionOf } from "../shared/bindings.ts";

type Side = "older" | "newer";

const SIDE_OF: Readonly<Record<string, Side>> = {
  "<": "older",
  "<=": "older",
  ">": "newer",
  ">=": "newer",
  lt: "older",
  lte: "older",
  gt: "newer",
  gte: "newer",
};

const OTHER_SIDE: Readonly<Record<Side, Side>> = { older: "newer", newer: "older" };

const STORED_TIME = /(?:At|_at)$/u;

const COMPARED = /(?:^|[\s(])(<=?|>=?)\s*$/u;

interface Compared {
  readonly node: ESTree.Node;
  readonly time: string;
  readonly side: Side;
}

function isNow(expression: ESTree.Node): boolean {
  if (expression.type === "Identifier") return expression.name === "now";

  if (expression.type === "MemberExpression") {
    return expression.property.type === "Identifier" && expression.property.name === "now";
  }

  return expression.type === "CallExpression" && isNow(expression.callee);
}

function isSpanBefore(context: Context, expression: ESTree.Node): boolean {
  if (expression.type === "BinaryExpression") {
    return expression.operator === "-" && isNow(expression.left);
  }

  if (expression.type !== "Identifier") return false;

  const definition = definitionOf(context, expression);

  return (
    definition?.type === "Variable" &&
    definition.node.type === "VariableDeclarator" &&
    definition.node.init?.type === "BinaryExpression" &&
    isSpanBefore(context, definition.node.init)
  );
}

function storedTime(context: Context, expression: ESTree.Node): string | null {
  if (expression.type === "ParenthesizedExpression") {
    return storedTime(context, expression.expression);
  }

  if (expression.type === "LogicalExpression" && expression.operator === "??") {
    return storedTime(context, expression.left);
  }

  return expression.type === "MemberExpression" &&
    expression.property.type === "Identifier" &&
    STORED_TIME.test(expression.property.name)
    ? context.sourceCode.getText(expression)
    : null;
}

function comparedPair(
  context: Context,
  node: ESTree.Node,
  [left, right]: readonly [ESTree.Node, ESTree.Node],
  side: Side,
): ReadonlyArray<Compared & { readonly other: ESTree.Node }> {
  const onLeft = storedTime(context, left);
  const onRight = storedTime(context, right);

  return [
    ...(onLeft === null ? [] : [{ node, time: onLeft, side, other: right }]),
    ...(onRight === null ? [] : [{ node, time: onRight, side: OTHER_SIDE[side], other: left }]),
  ];
}

function conditionAround(node: ESTree.Node): ESTree.Node {
  const { parent } = node;
  const joins =
    parent !== null &&
    (parent.type === "LogicalExpression" ||
      parent.type === "ParenthesizedExpression" ||
      (parent.type === "CallExpression" &&
        parent.callee.type === "Identifier" &&
        (parent.callee.name === "or" || parent.callee.name === "and")));

  return joins ? conditionAround(parent) : node;
}

export const oneSidedAgeRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Refuse a condition that waits until a stored time is old enough and never ends when that time lies in the future, as it does after the clock was set back.",
    },
    messages: {
      oneSided:
        "After the clock was set back, {{time}} lies in the future and this condition stays false until the clock has caught up. Compare it with longAgo (src/core/kernel/sql-expressions.ts) in a query or isLongAgo (src/core/contract/time-units.ts) in code, which also accept a time that far ahead.",
    },
  },
  createOnce(context) {
    const waiting: Array<Compared> = [];
    const seen: Array<Compared> = [];

    function note(node: ESTree.Node, pair: readonly [ESTree.Node, ESTree.Node], side: Side): void {
      for (const { other, ...compared } of comparedPair(context, node, pair, side)) {
        seen.push(compared);

        if (compared.side === "older" && isSpanBefore(context, other)) waiting.push(compared);
      }
    }

    return {
      before() {
        waiting.length = 0;
        seen.length = 0;
      },
      BinaryExpression(node) {
        const side = SIDE_OF[node.operator];

        if (side !== undefined) note(node, [node.left, node.right], side);
      },
      CallExpression(node) {
        const [left, right] = node.arguments;
        const side = node.callee.type === "Identifier" ? SIDE_OF[node.callee.name] : undefined;

        if (side !== undefined && left !== undefined && right !== undefined) {
          note(node, [left, right], side);
        }
      },
      TemplateLiteral(node) {
        for (const [index, left] of node.expressions.entries()) {
          const right = node.expressions[index + 1];
          const operator = COMPARED.exec(node.quasis[index + 1]?.value.raw ?? "")?.[1];
          const side = operator === undefined ? undefined : SIDE_OF[operator];

          if (right !== undefined && side !== undefined) note(node, [left, right], side);
        }
      },
      "Program:exit"() {
        for (const { node, time } of waiting) {
          const [start, end] = conditionAround(node).range;
          const escapes = seen.some(
            (other) =>
              other.side === "newer" &&
              other.time === time &&
              other.node.range[0] >= start &&
              other.node.range[1] <= end,
          );

          if (!escapes) context.report({ node, messageId: "oneSided", data: { time } });
        }
      },
    };
  },
});
