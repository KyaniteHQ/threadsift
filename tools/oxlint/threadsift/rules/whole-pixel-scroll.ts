import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree } from "@oxlint/plugins";

import { constantOf, propertyOf } from "../shared/constants.ts";
import { entriesOf } from "../shared/values.ts";

const OFFSETS = new Set(["scrollLeft", "scrollTop"]);
const ROUNDS = new Set(["ceil", "floor", "round", "trunc"]);
const KEEPS_WHOLE = new Set(["abs", "max", "min"]);
const WHOLE = new Set([
  ...OFFSETS,
  "clientHeight",
  "clientWidth",
  "offsetHeight",
  "offsetLeft",
  "offsetTop",
  "offsetWidth",
  "scrollHeight",
  "scrollWidth",
]);
const MOVES_BY = new Set(["scrollBy"]);
const MOVES_TO = new Set(["scroll", "scrollTo"]);
const SIDES = new Set(["left", "top"]);

const isMath = (node: ESTree.Node) =>
  node.type === "MemberExpression" &&
  node.object.type === "Identifier" &&
  node.object.name === "Math";

function isWhole(context: Context, given: ESTree.Node): boolean {
  const node = constantOf(context, given);
  const all = (parts: ReadonlyArray<ESTree.Node>) => parts.every((part) => isWhole(context, part));

  if (node.type === "Literal") return Number.isInteger(node.value);

  if (node.type === "UnaryExpression") return all([node.argument]);

  if (node.type === "BinaryExpression") {
    return node.operator !== "/" && all([node.left, node.right]);
  }

  if (node.type === "ConditionalExpression") return all([node.consequent, node.alternate]);

  if (node.type === "LogicalExpression") return all([node.left, node.right]);

  if (node.type !== "CallExpression") return WHOLE.has(propertyOf(node));

  const name = propertyOf(node.callee);

  return (
    isMath(node.callee) && (ROUNDS.has(name) || (KEEPS_WHOLE.has(name) && all(node.arguments)))
  );
}

function readsOffset(context: Context, given: ESTree.Node): boolean {
  const node = constantOf(context, given);

  if (node.type === "BinaryExpression" || node.type === "LogicalExpression") {
    return readsOffset(context, node.left) || readsOffset(context, node.right);
  }

  if (node.type === "ConditionalExpression") {
    return readsOffset(context, node.consequent) || readsOffset(context, node.alternate);
  }

  if (node.type === "CallExpression") {
    return node.arguments.some((each) => readsOffset(context, each));
  }

  return OFFSETS.has(propertyOf(node));
}

function distancesOf(context: Context, { arguments: given }: ESTree.CallExpression) {
  const [first] = given;
  const options = first === undefined ? null : constantOf(context, first);

  if (options?.type !== "ObjectExpression") return given;

  return [...entriesOf(options)].flatMap(([name, value]) => (SIDES.has(name) ? [value] : []));
}

export const wholePixelScrollRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Ask for a rounded distance when a scroll offset is moved by a measured gap, because the browser drops a part of a pixel.",
    },
    messages: {
      whole:
        "Round this distance with Math.ceil, Math.floor or Math.round. The browser keeps a scroll offset in whole pixels, so a gap under half a pixel is dropped each time and never closes.",
    },
  },
  createOnce(context) {
    const check = (node: ESTree.Node, distance: ESTree.Node) => {
      if (!isWhole(context, distance)) context.report({ node, messageId: "whole" });
    };

    return {
      AssignmentExpression(node) {
        if (!OFFSETS.has(propertyOf(node.left))) return;

        const isStep = node.operator === "+=" || node.operator === "-=";

        if (isStep || readsOffset(context, node.right)) check(node, node.right);
      },
      CallExpression(node) {
        const name = propertyOf(node.callee);

        if (!MOVES_BY.has(name) && !MOVES_TO.has(name)) return;

        for (const distance of distancesOf(context, node)) {
          if (MOVES_BY.has(name) || readsOffset(context, distance)) check(distance, distance);
        }
      },
    };
  },
});
