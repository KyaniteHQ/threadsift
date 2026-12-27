import { defineRule } from "@oxlint/plugins";
import type { ESTree } from "@oxlint/plugins";

import {
  calledMember,
  functionAround,
  isFunction,
  memberName,
  nodesIn,
} from "../shared/tree-walk.ts";

type Node = ESTree.Node;

const OUTSIDE_ANSWERS = new Set(["executeScript", "sendMessage"]);
const LISTENS = new Set(["addListener", "addEventListener"]);
const DEADLINE = /[Dd]eadline|DEADLINE|[Tt]imeout|TIMEOUT|_MS$|[a-z]Ms$/u;

function hasTimer(scope: Node): boolean {
  return nodesIn(scope).some(
    (node) =>
      node.type === "CallExpression" &&
      node.callee.type === "Identifier" &&
      node.callee.name === "setTimeout",
  );
}

function listens(scope: Node): boolean {
  return nodesIn(scope).some((node) => LISTENS.has(calledMember(node) ?? ""));
}

function namesDeadline(argument: Node): boolean {
  return nodesIn(argument).some((node) => node.type === "Identifier" && DEADLINE.test(node.name));
}

function valueOf(node: Node): Node {
  const { parent } = node;

  const passesOn =
    parent !== null &&
    ((parent.type === "MemberExpression" && parent.object === node) ||
      (parent.type === "CallExpression" && parent.callee === node));

  return passesOn ? valueOf(parent) : node;
}

function hasDeadlineBeside(call: ESTree.CallExpression, child: Node): boolean {
  return call.arguments.some(
    (argument) => argument !== child && !isFunction(argument) && namesDeadline(argument),
  );
}

function givenDeadline(call: Node): boolean {
  let child = call;
  let awaited = false;

  for (let { parent } = call; parent !== null; { parent } = parent) {
    if (parent.type === "AwaitExpression") awaited = true;

    if (isFunction(parent)) awaited = false;

    if (!awaited && parent.type === "CallExpression" && hasDeadlineBeside(parent, child)) {
      return true;
    }

    child = parent;
  }

  return false;
}

function isDropped(call: Node): boolean {
  const { parent } = valueOf(call);

  return parent?.type === "ExpressionStatement" || parent?.type === "UnaryExpression";
}

export const extensionWaitsRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Refuse a wait of the Extension on a tab, a port or a browser event that has no deadline: a tab can hang, a worker can stop, and the page then waits for good.",
    },
    messages: {
      outside:
        "{{method}} waits for a tab or a worker that may never answer. Pass the call as a function to a helper that takes a deadline (resultInTab in extension/lib/tab-result.ts).",
      listener:
        "This promise settles only when an event arrives, and the event may never come. Start a setTimeout beside the listener and settle the promise there.",
      port: "This port waits for a message of the background worker, which can stop without one. Ask through ask() (extension/lib/state.ts), which takes a deadline.",
    },
  },
  createOnce(context) {
    return {
      NewExpression(node) {
        const [executor] = node.arguments;

        if (
          node.callee.type === "Identifier" &&
          node.callee.name === "Promise" &&
          executor !== undefined &&
          listens(executor) &&
          !hasTimer(executor)
        ) {
          context.report({ node, messageId: "listener" });
        }
      },
      CallExpression(node) {
        const method = calledMember(node);

        if (method === null) return;

        if (OUTSIDE_ANSWERS.has(method) && !isDropped(node) && !givenDeadline(node)) {
          context.report({ node, messageId: "outside", data: { method } });
        }

        if (method !== "connect") return;

        const scope = functionAround(node);
        const reads =
          scope !== null && nodesIn(scope).some((each) => memberName(each) === "onMessage");

        if (reads && !hasTimer(scope)) context.report({ node, messageId: "port" });
      },
    };
  },
});
