import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree } from "@oxlint/plugins";

import { definitionOf } from "../shared/bindings.ts";
import {
  bodyNodes,
  calledName,
  functionAround,
  functionsAround,
  isBefore,
  leaves,
  memberName,
  nodesIn,
  ownNodes,
} from "../shared/node-walk.ts";
import type { FunctionNode, Node } from "../shared/node-walk.ts";
import { isFloating, localFunction, requestIn, requestOf } from "../shared/web-requests.ts";

const SCREEN_CODE = /^(?:use)?[A-Z]/u;

const GUARDS = /^(?:guard|run|start|use(?!Callback|Memo|EffectEvent)[A-Z]\w*)$/u;

const PRESS = /^on[A-Z]/u;

const RUNNING = /^(?:busy|pending|running|sending)$/u;

function awaitsGiven(context: Context, started: FunctionNode): boolean {
  return bodyNodes(started).some(
    (node) =>
      node.type === "AwaitExpression" &&
      [...nodesIn(node.argument)].some(
        (each) =>
          each.type === "CallExpression" &&
          each.callee.type === "Identifier" &&
          definitionOf(context, each.callee)?.type === "Parameter",
      ),
  );
}

function sendsWrite(context: Context, call: ESTree.CallExpression): boolean {
  if (requestOf(context, call) === "write") return true;

  const started = localFunction(context, call.callee);

  return (
    started !== null &&
    (requestIn(context, started, "write") !== null ||
      (started.async && awaitsGiven(context, started)))
  );
}

function isRendered(context: Context, node: Extract<Node, { type: "Identifier" }>): boolean {
  const holder = definitionOf(context, node)?.node;

  return holder?.type === "VariableDeclarator" && holder.id.type === "ArrayPattern";
}

function asksRunning(context: Context, test: Node): boolean {
  return ownNodes(test).some(
    (node) =>
      node.type === "CallExpression" ||
      memberName(node) === "current" ||
      (node.type === "Identifier" && RUNNING.test(node.name) && !isRendered(context, node)),
  );
}

function isPressHandler(owner: FunctionNode): boolean {
  const { parent } = owner;

  return (
    parent?.type === "JSXExpressionContainer" &&
    parent.parent.type === "JSXAttribute" &&
    parent.parent.name.type === "JSXIdentifier" &&
    PRESS.test(parent.parent.name.name)
  );
}

function isUnwatched(call: ESTree.CallExpression): boolean {
  if (isFloating(call)) return true;

  const owner = functionAround(call);

  return (
    owner !== null &&
    isPressHandler(owner) &&
    (call.parent.type === "AwaitExpression" || owner.body === call)
  );
}

function isGuarded(context: Context, owner: FunctionNode, call: Node): boolean {
  const user = owner.parent;

  if (
    user?.type === "CallExpression" &&
    user.callee !== owner &&
    GUARDS.test(calledName(user) ?? "")
  ) {
    return true;
  }

  return bodyNodes(owner).some((node) => {
    if (!isBefore(node, call)) return false;

    if (node.type === "CallExpression") return calledName(node) === "take";

    return (
      node.type === "IfStatement" && leaves(node.consequent) && asksRunning(context, node.test)
    );
  });
}

function nameOf(owner: FunctionNode | undefined): string {
  if (owner === undefined) return "";

  if (owner.id !== null) return owner.id.name;

  const holder = owner.parent;

  return holder?.type === "VariableDeclarator" && holder.id.type === "Identifier"
    ? holder.id.name
    : "";
}

export const singleFlightRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Refuse a write that a press starts without waiting for it and without asking whether one is running already: two quick presses then send it twice.",
    },
    messages: {
      many: "Nobody waits for this write and nothing here asks whether it is still running, so two quick presses send it twice; the busy state arrives only with the next render. Start it through guard of useGuard (web/src/base/use-form.ts) or run of useActionFlow.",
    },
    schema: [],
  },
  createOnce(context) {
    return {
      CallExpression(call) {
        if (!isUnwatched(call) || !sendsWrite(context, call)) return;

        const owners = functionsAround(call);

        if (owners.length < 2 || !SCREEN_CODE.test(nameOf(owners.at(-1)))) return;

        if (!owners.some((owner) => isGuarded(context, owner, call))) {
          context.report({ node: call, messageId: "many" });
        }
      },
    };
  },
});
