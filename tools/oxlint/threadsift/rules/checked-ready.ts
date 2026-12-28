import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree } from "@oxlint/plugins";

import { valueOf } from "../shared/browser-names.ts";
import { calledName, isFunction, memberName, ownNodes, unwrapped } from "../shared/node-walk.ts";
import type { Node } from "../shared/node-walk.ts";

const READY = "ready";

const VALUE_DEPTH = 3;

const TAGS = new Set(["kind", "status", "state"]);

const EMPTY_NAME = /^(?:EMPTY|NO|NONE|NOTHING)(?:_|$)/u;

function isEmpty(node: Node): boolean {
  if (node.type === "ArrayExpression") return node.elements.length === 0;

  if (node.type === "ObjectExpression") return node.properties.length === 0;

  return node.type === "Identifier" && EMPTY_NAME.test(node.name);
}

function comparesTag(test: Node): boolean {
  return (
    test.type === "BinaryExpression" &&
    TAGS.has(memberName(test.left) ?? "") &&
    test.right.type === "Literal" &&
    typeof test.right.value === "string"
  );
}

function isReadyTest(test: Node): boolean {
  return (
    comparesTag(test) &&
    test.type === "BinaryExpression" &&
    test.operator === "===" &&
    test.right.type === "Literal" &&
    test.right.value === READY
  );
}

function answersEmpty(node: Node): boolean {
  if (node.type !== "CallExpression" || calledName(node) !== "catch") return false;

  const [callback] = node.arguments;

  return callback !== undefined && isFunction(callback) && callback.body !== null
    ? isEmpty(callback.body)
    : false;
}

function comparesNull(test: Node): boolean {
  return (
    test.type === "BinaryExpression" &&
    test.left.type === "Identifier" &&
    test.right.type === "Literal" &&
    test.right.value === null
  );
}

function mayBeMissing(node: Node): boolean {
  return node.type === "MemberExpression" && node.optional && node.object.type === "Identifier";
}

function standsIn(node: Node): boolean {
  if (node.type === "ConditionalExpression") {
    return (
      isReadyTest(node.test) ||
      (comparesNull(node.test) && (isEmpty(node.consequent) || isEmpty(node.alternate))) ||
      (comparesTag(node.test) && (isEmpty(node.consequent) || isEmpty(node.alternate)))
    );
  }

  if (node.type === "LogicalExpression" && node.operator !== "&&") {
    return isEmpty(node.right) && ownNodes(node.left).some((each) => mayBeMissing(each));
  }

  return answersEmpty(node);
}

function standInWithin(context: Context, content: Node, depth = VALUE_DEPTH): boolean {
  return ownNodes(valueOf(context, content)).some((node) => {
    if (standsIn(node)) return true;

    return (
      node.type === "Identifier" &&
      depth > 0 &&
      valueOf(context, node) !== node &&
      standInWithin(context, node, depth - 1)
    );
  });
}

function claimsReady(property: ESTree.ObjectExpression["properties"][number]): boolean {
  if (property.type !== "Property" || property.key.type !== "Identifier") return false;

  const value = unwrapped(property.value);

  return TAGS.has(property.key.name) && value.type === "Literal" && value.value === READY;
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
      ObjectExpression({ properties }) {
        if (!properties.some((property) => claimsReady(property))) return;

        for (const property of properties) {
          const content = property.type === "Property" ? property.value : property.argument;

          if (standInWithin(context, content)) {
            context.report({ node: content, messageId: "claimed" });
          }
        }
      },
    };
  },
});
