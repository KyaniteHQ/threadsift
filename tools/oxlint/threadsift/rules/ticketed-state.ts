import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree } from "@oxlint/plugins";

import { calledAs, definitionOf, originalName } from "../shared/bindings.ts";
import { valueOf } from "../shared/browser-names.ts";
import {
  bodyNodes,
  calledName,
  contains,
  functionAround,
  functionsAround,
  isBefore,
  leaves,
  memberName,
  nodesIn,
  ownNodes,
} from "../shared/node-walk.ts";
import type { FunctionNode, Node } from "../shared/node-walk.ts";
import { isUpdate, setterOf } from "../shared/state-setters.ts";
import { isFloating, localFunction } from "../shared/web-requests.ts";

const CALL_DEPTH = 2;

function holderOf(context: Context, node: Node): Node | null {
  if (node.type !== "Identifier") return null;

  const definition = definitionOf(context, node);
  const holder = definition?.node;

  if (holder === undefined) return null;

  if (holder.type === "VariableDeclarator" && holder.id.type === "ArrayPattern") return null;

  return definition?.name ?? null;
}

function sourceOfSignal(context: Context, signal: Node): Node {
  const source = valueOf(context, signal);

  if (source !== signal || signal.type !== "Identifier") return source;

  const holder = definitionOf(context, signal)?.node;

  return holder?.type === "VariableDeclarator" &&
    holder.id.type === "ObjectPattern" &&
    holder.init !== null &&
    originalName(context, signal) === "signal"
    ? holder.init
    : source;
}

function controllerOf(context: Context, source: Node): Node | null {
  const object =
    source.type === "MemberExpression" && memberName(source) === "signal" ? source.object : source;

  return valueOf(context, object).type === "NewExpression" ? holderOf(context, object) : null;
}

function ticketOfSignal(context: Context, signal: Node): Node | null {
  const source = sourceOfSignal(context, signal);

  if (source.type !== "CallExpression") return controllerOf(context, source);

  return source.callee.type === "MemberExpression" &&
    /^(?:current|take)$/u.test(calledName(source) ?? "")
    ? holderOf(context, source.callee.object)
    : null;
}

function ticketIn(context: Context, test: Node): Node | null {
  for (const node of ownNodes(test)) {
    if (
      node.type === "MemberExpression" &&
      memberName(node) === "aborted" &&
      node.object.type !== "CallExpression"
    ) {
      const ticket = ticketOfSignal(context, node.object);

      if (ticket !== null) return ticket;
    }

    if (
      node.type !== "BinaryExpression" ||
      !/^[!=]==$/u.test(node.operator) ||
      node.right.type === "Literal"
    ) {
      continue;
    }

    for (const side of [node.left, node.right]) {
      if (side.type === "MemberExpression" && memberName(side) === "current") {
        const ticket = holderOf(context, side.object);

        if (ticket !== null) return ticket;
      }
    }
  }

  return null;
}

function ticketAround(context: Context, call: ESTree.CallExpression): Node | null {
  let child: Node = call;

  for (let at: Node | null = call.parent; at !== null; at = at.parent) {
    const tests =
      at.type === "IfStatement" && at.consequent === child
        ? [at.test]
        : at.type === "BlockStatement"
          ? at.body.flatMap((each) =>
              each.type === "IfStatement" && isBefore(each, call) && leaves(each.consequent)
                ? [each.test]
                : [],
            )
          : [];

    for (const test of tests) {
      const ticket = ticketIn(context, test);

      if (ticket !== null) return ticket;
    }

    child = at;
  }

  return null;
}

const RENEWS = new Set(["abort", "take"]);

function changedRef(node: Node): Node | null {
  if (node.type === "AssignmentExpression") {
    return node.left.type === "MemberExpression" && memberName(node.left) === "current"
      ? node.left.object
      : null;
  }

  if (node.type !== "CallExpression" || node.callee.type !== "MemberExpression") return null;

  if (!RENEWS.has(calledName(node) ?? "")) return null;

  const { object } = node.callee;

  return object.type === "MemberExpression" && memberName(object) === "current"
    ? object.object
    : object;
}

function renews(context: Context, owner: Node, ticket: Node, depth = CALL_DEPTH): boolean {
  return [...nodesIn(owner)].some((node) => {
    const changed = changedRef(node);

    if (changed !== null && holderOf(context, changed) === ticket) return true;

    const called = node.type === "CallExpression" ? localFunction(context, node.callee) : null;

    return called !== null && depth > 0 && renews(context, called, ticket, depth - 1);
  });
}

function touches(context: Context, call: ESTree.CallExpression, ticket: Node): boolean {
  return functionsAround(call)
    .slice(0, -1)
    .some((owner) => contains(owner, ticket) || renews(context, owner, ticket));
}

function isUpdater(context: Context, value: Node | undefined): boolean {
  if (value === undefined) return false;

  return isUpdate(value) || (localFunction(context, value)?.params.length ?? 0) > 0;
}

function joins(node: Node, now: string): boolean {
  if (node.type !== "CallExpression" || node.callee.type !== "MemberExpression") return false;

  return (
    calledName(node) === "concat" &&
    [node.callee.object, ...node.arguments].some((each) =>
      ownNodes(each).some((inner) => inner.type === "Identifier" && inner.name === now),
    )
  );
}

function isAdded(node: Node, now: string): boolean {
  if (joins(node, now)) return true;

  return (
    node.type === "ArrayExpression" &&
    node.elements.length > 1 &&
    node.elements.some(
      (each) =>
        each?.type === "SpreadElement" &&
        [...nodesIn(each)].some((inner) => inner.type === "Identifier" && inner.name === now),
    )
  );
}

function addsTo(context: Context, given: Node | undefined): boolean {
  const updater = given === undefined ? null : localFunction(context, given);
  const [now] = updater?.params ?? [];

  if (updater === null || now?.type !== "Identifier") return false;

  return bodyNodes(updater).some((node) => {
    if (isAdded(node, now.name)) return true;

    const helper = node.type === "CallExpression" ? localFunction(context, node.callee) : null;
    const [first] = helper?.params ?? [];

    return (
      helper !== null &&
      first?.type === "Identifier" &&
      bodyNodes(helper).some((each) => isAdded(each, first.name))
    );
  });
}

function isCurrent(node: Node | null): boolean {
  if (node === null) return false;

  return memberName(node.type === "CallExpression" ? node.callee : node) === "current";
}

function isAsked(owner: Node, name: string): boolean {
  return [...nodesIn(owner)].some((node) => {
    if (node.type === "BinaryExpression" && /^[!=]==$/u.test(node.operator)) {
      return [node.left, node.right].some(
        (side, at, sides) =>
          side.type === "Identifier" && side.name === name && isCurrent(sides[1 - at] ?? null),
      );
    }

    return (
      node.type === "MemberExpression" &&
      memberName(node) === "aborted" &&
      node.object.type === "Identifier" &&
      node.object.name === name
    );
  });
}

function names(call: ESTree.CallExpression, name: string): boolean {
  return [...nodesIn(call)].some((node) => node.type === "Identifier" && node.name === name);
}

const EFFECTS = new Set(["useEffect", "useLayoutEffect"]);

function callingHook(context: Context, { parent }: FunctionNode): string {
  return parent?.type === "CallExpression" ? calledAs(context, parent) : "";
}

function ticketObject(init: Node | null): Node | null {
  const member = init?.type === "CallExpression" ? init.callee : init;

  return member?.type === "MemberExpression" ? member.object : null;
}

function refusesSecond(context: Context, owner: FunctionNode, ticket: Node | null): boolean {
  return bodyNodes(owner).some(
    (node) =>
      node.type === "IfStatement" &&
      leaves(node.consequent) &&
      ownNodes(node.test).some((each) => {
        if (each.type !== "MemberExpression" || memberName(each) !== "current") return false;

        const running = holderOf(context, each.object);

        return running !== null && running !== ticket && renews(context, owner, running, 0);
      }),
  );
}

function isShared(context: Context, { id, init }: ESTree.VariableDeclarator): boolean {
  const owner = functionAround(id);

  if (id.type !== "Identifier" || !isCurrent(init) || owner === null) return false;

  if (EFFECTS.has(callingHook(context, owner))) return false;

  const ticket = ticketObject(init);

  const holder = ticket === null ? null : holderOf(context, ticket);

  if (holder !== null && renews(context, owner, holder)) return false;

  if (refusesSecond(context, owner, holder)) return false;

  return [...nodesIn(owner)].some(
    (node) =>
      node.type === "CallExpression" &&
      (setterOf(context, node.callee) === null
        ? node.parent.type !== "ExpressionStatement" &&
          isFloating(node) &&
          (init?.type === "CallExpression" ? names(node, id.name) : isAsked(node, id.name))
        : isAsked(owner, id.name) && addsTo(context, node.arguments[0])),
  );
}

export const ticketedStateRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Require every change of a state whose answers carry a ticket to replace the ticket too: an answer on its way otherwise puts the old value back.",
    },
    messages: {
      untouched:
        "An answer sets this state only while its ticket is the newest one, and this change leaves the ticket as it is, so an answer that is still on its way puts the old value back. Take a new ticket here, or abort the running request.",
      shared:
        "This adds an answer to the state under the ticket that is there already, so a second press reads the same page under the same ticket and both answers are added. Take a new one with ticket.take().",
    },
    schema: [],
  },
  createOnce(context) {
    return {
      VariableDeclarator(ticket) {
        if (isShared(context, ticket)) context.report({ node: ticket, messageId: "shared" });
      },
      Program(program) {
        const states = new Map<Node, Array<ESTree.CallExpression>>();

        for (const node of nodesIn(program)) {
          if (node.type !== "CallExpression") continue;

          const setter = setterOf(context, node.callee);

          if (setter?.kind === "state" && functionsAround(node).length > 1) {
            states.set(setter.owner, [...(states.get(setter.owner) ?? []), node]);
          }
        }

        for (const calls of states.values()) {
          const ticket = calls
            .map((call) => ticketAround(context, call))
            .find((each) => each !== null);

          if (ticket === undefined) continue;

          for (const node of calls) {
            if (
              !isUpdater(context, node.arguments[0]) &&
              ticketAround(context, node) !== ticket &&
              !touches(context, node, ticket)
            ) {
              context.report({ node, messageId: "untouched" });
            }
          }
        }
      },
    };
  },
});
