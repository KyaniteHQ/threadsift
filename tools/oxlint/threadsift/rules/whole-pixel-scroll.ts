import { defineRule } from "@oxlint/plugins";
import type { ESTree } from "@oxlint/plugins";

const OFFSETS = new Set(["scrollLeft", "scrollTop"]);
const ROUNDS = new Set(["ceil", "floor", "round", "trunc"]);
const WHOLE = new Set(["clientHeight", "clientWidth", "offsetHeight", "offsetTop", "offsetWidth"]);

const propertyOf = (node: ESTree.Node) =>
  node.type === "MemberExpression" && node.property.type === "Identifier" ? node.property.name : "";

function isWhole(node: ESTree.Node): boolean {
  if (node.type === "Literal") return Number.isInteger(node.value);

  if (node.type === "UnaryExpression") return isWhole(node.argument);

  if (node.type === "CallExpression") return ROUNDS.has(propertyOf(node.callee));

  return WHOLE.has(propertyOf(node));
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
    return {
      AssignmentExpression(node) {
        if (
          (node.operator === "+=" || node.operator === "-=") &&
          OFFSETS.has(propertyOf(node.left)) &&
          !isWhole(node.right)
        ) {
          context.report({ node, messageId: "whole" });
        }
      },
    };
  },
});
