import { defineRule } from "@oxlint/plugins";
import type { ESTree } from "@oxlint/plugins";

import { calledName, isFunction, memberName } from "../shared/tree-walk.ts";

function writtenInto(node: ESTree.Node): boolean {
  let child = node;

  for (let { parent } = node; parent !== null; { parent } = parent) {
    if (isFunction(parent)) return false;

    if (parent.type === "AssignmentExpression") {
      return parent.right === child && parent.left.type === "MemberExpression";
    }

    child = parent;
  }

  return false;
}

export const followedMediaQueryRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Refuse writing the one-time answer of a media query into the page, which then misses every later change of the system setting.",
    },
    messages: {
      once: "This writes what the media query says now, and nothing updates it when the setting changes. Keep the query in a constant and write again in its change event, or let CSS decide with @media.",
    },
  },
  createOnce(context) {
    return {
      MemberExpression(node) {
        if (
          memberName(node) === "matches" &&
          calledName(node.object) === "matchMedia" &&
          writtenInto(node)
        ) {
          context.report({ node, messageId: "once" });
        }
      },
    };
  },
});
