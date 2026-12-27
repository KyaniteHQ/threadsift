import { defineRule } from "@oxlint/plugins";

import { isFunction, memberName } from "../shared/node-walk.ts";
import type { Node } from "../shared/node-walk.ts";

const READY = "ready";

const TAGS = new Set(["kind", "status", "state"]);

function readyTagOf(test: Node): string | null {
  if (test.type !== "BinaryExpression" || test.operator !== "===") return null;

  const tag = memberName(test.left);

  return tag !== null &&
    TAGS.has(tag) &&
    test.right.type === "Literal" &&
    test.right.value === READY
    ? tag
    : null;
}

function claimsReady(node: Node, tag: string): boolean {
  return (
    node.type === "ObjectExpression" &&
    node.properties.some(
      (property) =>
        property.type === "Property" &&
        property.key.type === "Identifier" &&
        property.key.name === tag &&
        property.value.type === "Literal" &&
        property.value.value === READY,
    )
  );
}

export const checkedReadyRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Refuse a ready state that is built with a stand-in for content that is not ready: a read that failed then looks like an empty list.",
    },
    messages: {
      claimed:
        "This object says ready, and it fills in a stand-in when the source is not ready, so a failed read looks like empty content. Choose the state from the source first, and build the ready object only from ready content.",
    },
    schema: [],
  },
  createOnce(context) {
    return {
      ConditionalExpression(node) {
        const tag = readyTagOf(node.test);

        if (tag === null) return;

        for (let at: Node | null = node.parent; at !== null && !isFunction(at); at = at.parent) {
          if (claimsReady(at, tag)) context.report({ node, messageId: "claimed" });
        }
      },
    };
  },
});
