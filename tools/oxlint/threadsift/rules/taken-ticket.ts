import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree } from "@oxlint/plugins";

import { bodyNodes, calledName, functionAround, memberName, nodesIn } from "../shared/node-walk.ts";
import type { FunctionNode, Node } from "../shared/node-walk.ts";
import { isFloating, localFunction, requestIn, requestOf } from "../shared/web-requests.ts";

function startsRead(context: Context, call: ESTree.CallExpression): boolean {
  if (requestOf(context, call) === "read") return true;

  const started = localFunction(context, call.callee);

  return started !== null && requestIn(context, started, "read") !== null;
}

function isCurrent(node: Node | null): boolean {
  if (node === null) return false;

  return memberName(node.type === "CallExpression" ? node.callee : node) === "current";
}

function comparedNames(owner: FunctionNode): ReadonlySet<string> {
  const names = new Set<string>();

  for (const node of nodesIn(owner)) {
    if (
      node.type === "MemberExpression" &&
      memberName(node) === "aborted" &&
      node.object.type === "Identifier"
    ) {
      names.add(node.object.name);
    }

    if (node.type === "BinaryExpression" && /^[!=]==$/u.test(node.operator)) {
      const { left, right } = node;

      if (isCurrent(left) && right.type === "Identifier") names.add(right.name);

      if (isCurrent(right) && left.type === "Identifier") names.add(left.name);
    }
  }

  return names;
}

function sharedTicket(owner: FunctionNode, read: ESTree.CallExpression): Node | null {
  const nodes = bodyNodes(owner);
  const takes = nodes.some(
    (node) =>
      (node.type === "CallExpression" && calledName(node) === "take") ||
      (node.type === "AssignmentExpression" && isCurrent(node.left)),
  );

  if (takes) return null;

  const compared = comparedNames(owner);
  const given = new Set(
    [...nodesIn(read)].flatMap((node) => (node.type === "Identifier" ? [node.name] : [])),
  );

  return (
    nodes.find(
      (node) =>
        node.type === "VariableDeclarator" &&
        node.id.type === "Identifier" &&
        isCurrent(node.init) &&
        (compared.has(node.id.name) ||
          (node.init?.type === "CallExpression" && given.has(node.id.name))),
    ) ?? null
  );
}

export const takenTicketRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Require a read that nobody waits for to take a new ticket: two reads under one ticket both count as the newest, and both store their answer.",
    },
    messages: {
      shared:
        "This reads the current ticket for a read that nobody waits for, so a second press starts a second read under the same ticket and both answers are stored. Take a new one with ticket.take().",
    },
    schema: [],
  },
  createOnce(context) {
    return {
      CallExpression(call) {
        const owner = functionAround(call);

        if (owner === null || !isFloating(call) || !startsRead(context, call)) return;

        const node = sharedTicket(owner, call);

        if (node !== null) context.report({ node, messageId: "shared" });
      },
    };
  },
});
