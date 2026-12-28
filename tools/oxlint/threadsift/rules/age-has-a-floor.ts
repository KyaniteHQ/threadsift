import { defineRule } from "@oxlint/plugins";
import type { Context } from "@oxlint/plugins";

import type { Node } from "../shared/react-code.ts";
import {
  calleeName,
  functionAround,
  functionOf,
  literalOf,
  nodesIn,
  pathOf,
  plain,
  spreadOut,
  valueOf,
} from "../shared/react-code.ts";

const FLIPPED = new Map([
  [">", "<"],
  [">=", "<="],
  ["<", ">"],
  ["<=", ">="],
]);
const NOW = /^(?:now|today)$/iu;
const KEEPS_SIGN = new Set(["ceil", "floor", "round", "trunc"]);

interface Comparison {
  readonly age: Node;
  readonly operator: string;
  readonly limit: Node;
}

function comparisonsOf(node: Node): ReadonlyArray<Comparison> {
  if (node.type !== "BinaryExpression" || !/^[<>=!]/u.test(node.operator)) return [];

  const { left, right, operator } = node;

  return [
    { age: left, operator, limit: right },
    { age: right, operator: FLIPPED.get(operator) ?? operator, limit: left },
  ];
}

function callPath(context: Context, node: Node): string {
  return node.type === "CallExpression" ? (pathOf(context, node.callee) ?? "") : "";
}

function tellsNow(context: Context, node: Node): boolean {
  return spreadOut(context, node).some(
    (each) =>
      (each.type === "Identifier" &&
        NOW.test(each.name) &&
        !(each.parent?.type === "MemberExpression" && each.parent.property === each)) ||
      /^(?:window\.)?(?:Date\.)?now$/u.test(callPath(context, each)) ||
      (each.type === "NewExpression" &&
        each.callee.type === "Identifier" &&
        each.callee.name === "Date" &&
        each.arguments.length === 0),
  );
}

function differenceIn(context: Context, node: Node): Node | null {
  const at = valueOf(context, node);

  if (at.type === "CallExpression" && KEEPS_SIGN.has(calleeName(at) ?? "")) {
    const [inner] = at.arguments;

    return inner === undefined ? null : differenceIn(context, inner);
  }

  const helper = at.type === "CallExpression" ? functionOf(context, at.callee) : null;

  if (helper !== null) {
    const given = nodesIn(context, helper, { nested: false }).flatMap((each) =>
      each.type === "ReturnStatement" && each.argument !== null ? [each.argument] : [],
    );
    const answers =
      helper.body?.type === "BlockStatement" || helper.body === null ? given : [helper.body];

    return answers.map((each) => differenceIn(context, each)).find((each) => each !== null) ?? null;
  }

  if (at.type !== "BinaryExpression") return null;

  if (at.operator === "/" || at.operator === "*") return differenceIn(context, at.left);

  if (at.operator !== "-" || !tellsNow(context, at.left) || tellsNow(context, at.right)) {
    return null;
  }

  const since = pathOf(context, at.right) ?? "";

  return since.startsWith("this.") || since.endsWith(".current") ? null : at;
}

export const ageHasAFloorRule = defineRule({
  meta: {
    type: "problem",
    docs: { description: "Refuse to compare the age of a date with an upper bound only." },
    messages: {
      future:
        "The age is negative for a time in the future, from a clock that differs or a date that was given, and a negative age passes this test. Test the lower bound too, or take Math.max(0, ...).",
    },
  },
  createOnce(context) {
    return {
      BinaryExpression(node) {
        const [found] = comparisonsOf(node).flatMap(({ age, operator, limit }) => {
          const bounds = (operator === "<" || operator === "<=") && literalOf(context, limit) !== 0;
          const difference = bounds ? differenceIn(context, age) : null;

          return difference === null ? [] : [{ age, difference }];
        });

        if (found === undefined) return;

        const { age, difference } = found;
        const text = context.sourceCode.getText(age);
        const same = (other: Node): boolean =>
          context.sourceCode.getText(other) === text || valueOf(context, other) === difference;
        const { left, right } =
          difference.type === "BinaryExpression" ? difference : { left: age, right: age };
        const isPair = (one: Node, other: Node): boolean =>
          context.sourceCode.getText(one) === context.sourceCode.getText(left) &&
          context.sourceCode.getText(other) === context.sourceCode.getText(right);

        let whole: Node = node;

        while (whole.parent?.type === "LogicalExpression") whole = whole.parent;

        const floored = nodesIn(context, functionAround(node) ?? context.sourceCode.ast).some(
          (each) =>
            each !== node &&
            comparisonsOf(plain(each)).some(
              (other) =>
                isPair(other.age, other.limit) ||
                (same(other.age) && literalOf(context, other.limit) === 0),
            ),
        );
        const between = nodesIn(context, whole).some(
          (each) =>
            each !== node &&
            comparisonsOf(each).some(
              ({ age: other, operator }) => same(other) && [">", ">=", "==="].includes(operator),
            ),
        );

        if (!floored && !between) context.report({ node, messageId: "future" });
      },
    };
  },
});
