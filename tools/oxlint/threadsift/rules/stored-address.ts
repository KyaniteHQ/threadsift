import { defineRule } from "@oxlint/plugins";
import type { ESTree } from "@oxlint/plugins";

import { calledMember, functionAround, memberName, nodesIn } from "../shared/tree-walk.ts";

type Node = ESTree.Node;

const ADDRESS = "instance";
const TOKEN = "token";

function keyOf(property: Node): string | null {
  if (property.type !== "Property") return null;

  if (property.key.type === "Identifier") return property.computed ? null : property.key.name;

  return property.key.type === "Literal" ? String(property.key.value) : null;
}

function setsAlone(object: ESTree.ObjectExpression): boolean {
  const keys = new Set(object.properties.map((property) => keyOf(property)));

  return keys.has(ADDRESS) && !keys.has(TOKEN);
}

function assignedMember(node: Node): string | null {
  return node.type === "AssignmentExpression" ? memberName(node.left) : null;
}

function removesOne(call: ESTree.CallExpression): boolean {
  if (calledMember(call) !== "remove") return false;

  if (!nodesIn(call.callee).some((each) => memberName(each) === "storage")) return false;

  const keys = new Set(
    nodesIn(call).flatMap((node) => (node.type === "Literal" ? [String(node.value)] : [])),
  );

  return keys.has(ADDRESS) !== keys.has(TOKEN);
}

export const storedAddressRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Keep the Threadsift address and its agent token together in every change of the Extension's storage, so that a token never goes to an address it was not entered for.",
    },
    messages: {
      alone:
        "This changes the stored address and leaves the agent token of the old address in place, so the Extension sends that token to the new address. Name both instance and token in the same change, as storeConfig does in extension/lib/credentials.ts.",
      removed:
        "This removes the address or the agent token and keeps the other one. Remove both in the same call.",
    },
  },
  createOnce(context) {
    return {
      ObjectExpression(node) {
        if (setsAlone(node)) context.report({ node, messageId: "alone" });
      },
      AssignmentExpression(node) {
        if (assignedMember(node) !== ADDRESS) return;

        const scope = functionAround(node) ?? context.sourceCode.ast;

        if (!nodesIn(scope).some((each) => assignedMember(each) === TOKEN)) {
          context.report({ node, messageId: "alone" });
        }
      },
      CallExpression(node) {
        if (removesOne(node)) context.report({ node, messageId: "removed" });
      },
    };
  },
});
