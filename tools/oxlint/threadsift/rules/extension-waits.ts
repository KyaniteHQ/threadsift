import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree } from "@oxlint/plugins";

import { definitionOf } from "../shared/bindings.ts";
import {
  calledMember,
  calledName,
  functionAround,
  isFunction,
  memberName,
  nodesIn,
} from "../shared/tree-walk.ts";

type Node = ESTree.Node;

const OUTSIDE_ANSWERS = new Set(["executeScript", "sendMessage", "sendNativeMessage"]);
const LISTENS = new Set(["addListener", "addEventListener"]);
const DEADLINE = /[Dd]eadline|DEADLINE|[Tt]imeout|TIMEOUT|_MS$|[a-z]Ms$/u;

const SHORTEST_DEADLINE_MS = 100;

function hasTimer(scope: Node): boolean {
  return nodesIn(scope).some(
    (node) =>
      calledName(node) === "setTimeout" ||
      calledMember(node) === "setTimeout" ||
      (calledMember(node) === "timeout" && node.type === "CallExpression"),
  );
}

function madeAs(context: Context, name: Node): Node | null {
  const definition = name.type === "Identifier" ? definitionOf(context, name) : null;
  const made = definition?.node;

  if (made?.type === "VariableDeclarator") return made.init;

  return made?.type === "FunctionDeclaration" && made.id === definition?.name ? made : null;
}

function reachesTimer(context: Context, scope: Node, seen: ReadonlySet<Node> = new Set()): boolean {
  return (
    hasTimer(scope) ||
    nodesIn(scope).some((node) => {
      const made = madeAs(context, node);

      return (
        made !== null && !seen.has(made) && reachesTimer(context, made, new Set([...seen, made]))
      );
    })
  );
}

function listens(scope: Node): boolean {
  return nodesIn(scope).some((node) => LISTENS.has(calledMember(node) ?? ""));
}

function namesDeadline(argument: Node): boolean {
  return nodesIn(argument).some(
    (node) =>
      (node.type === "Identifier" && DEADLINE.test(node.name)) ||
      (node.type === "Literal" &&
        typeof node.value === "number" &&
        node.value >= SHORTEST_DEADLINE_MS),
  );
}

function runsOut(context: Context, node: Node): boolean {
  return (
    reachesTimer(context, node) ||
    nodesIn(node).some((each) => each.type === "Identifier" && DEADLINE.test(each.name))
  );
}

function racesTimer(context: Context, list: ESTree.ArrayExpression, child: Node): boolean {
  const { parent } = list;

  return (
    parent.type === "CallExpression" &&
    ["race", "any"].includes(calledMember(parent) ?? "") &&
    list.elements.some((each) => each !== null && each !== child && runsOut(context, each))
  );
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

function givenDeadline(context: Context, call: Node): boolean {
  let child = call;
  let awaited = false;

  for (let { parent } = call; parent !== null; { parent } = parent) {
    if (parent.type === "AwaitExpression") awaited = true;

    if (isFunction(parent)) awaited = false;

    if (
      !awaited &&
      ((parent.type === "CallExpression" && hasDeadlineBeside(parent, child)) ||
        (parent.type === "ArrayExpression" && racesTimer(context, parent, child)))
    ) {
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
          !reachesTimer(context, executor)
        ) {
          context.report({ node, messageId: "listener" });
        }
      },
      CallExpression(node) {
        const method = calledMember(node);

        if (method === null) return;

        if (OUTSIDE_ANSWERS.has(method) && !isDropped(node) && !givenDeadline(context, node)) {
          context.report({ node, messageId: "outside", data: { method } });
        }

        if (method !== "connect") return;

        const scope = functionAround(node);
        const reads =
          scope !== null && nodesIn(scope).some((each) => memberName(each) === "onMessage");

        if (reads && !reachesTimer(context, scope)) context.report({ node, messageId: "port" });
      },
    };
  },
});
