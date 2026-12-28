import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree } from "@oxlint/plugins";

import { calledAs, definitionOf, originalName } from "../shared/bindings.ts";
import { browserName, valueOf } from "../shared/browser-names.ts";
import {
  bodyNodes,
  calledName,
  functionAround,
  isBefore,
  leaves,
  memberName,
  ownNodes,
} from "../shared/node-walk.ts";
import type { FunctionNode, Node } from "../shared/node-walk.ts";
import { isGuardedAfter } from "../shared/state-setters.ts";
import { localFunction } from "../shared/web-requests.ts";

export const METHODS_WITHOUT_VISIT: ReadonlyMap<string, number> = new Map([
  ["leave", 0],
  ["navigate", 1],
  ["renew", 0],
  ["step", 1],
]);

const SETTLERS = new Set(["catch", "finally", "then"]);

const HISTORY_MOVES = new Set(["back", "forward", "go", "pushState", "replaceState"]);

const LOCATION_MOVES = new Set(["assign", "reload", "replace"]);

function movesPage(context: Context, callee: ESTree.MemberExpression): boolean {
  const name = memberName(callee) ?? "";
  const target = browserName(context, callee.object);

  return (
    (target === "history" && HISTORY_MOVES.has(name)) ||
    (target === "location" && LOCATION_MOVES.has(name))
  );
}

function setsAddress(context: Context, target: Node): boolean {
  if (browserName(context, target) === "location") return true;

  return (
    target.type === "MemberExpression" &&
    memberName(target) === "href" &&
    browserName(context, target.object) === "location"
  );
}

function isHandedOver(context: Context, callee: Node): boolean {
  const definition = callee.type === "Identifier" ? definitionOf(context, callee) : null;

  return (
    definition?.type === "Parameter" ||
    (definition?.node.type === "VariableDeclarator" && definition.node.id.type === "ObjectPattern")
  );
}

function isMethod(name: string, call: ESTree.CallExpression): boolean {
  return METHODS_WITHOUT_VISIT.get(name) === call.arguments.length;
}

function movesRoute(context: Context, call: ESTree.CallExpression): boolean {
  const callee = valueOf(context, call.callee);

  if (callee.type === "MemberExpression") {
    return movesPage(context, callee) || isMethod(memberName(callee) ?? "", call);
  }

  if (callee.type === "CallExpression") {
    const [, first = "", rest = ""] = /^use(\w)(\w*)$/u.exec(calledAs(context, callee)) ?? [];

    return isMethod(first.toLowerCase() + rest, call);
  }

  return (
    callee.type === "Identifier" &&
    isMethod(originalName(context, callee), call) &&
    isHandedOver(context, callee)
  );
}

function answeredAt(owner: FunctionNode, call: Node): number | null {
  const awaited = bodyNodes(owner).findLast(
    (node) => node.type === "AwaitExpression" && isBefore(node, call),
  );

  if (awaited !== undefined) return awaited.range[1];

  const user = owner.parent;

  if (user?.type !== "CallExpression" || user.callee === owner) return null;

  return user.parent.type === "AwaitExpression" || SETTLERS.has(calledName(user) ?? "")
    ? owner.range[0]
    : null;
}

const SCROLLS = /^scroll(?:[A-Z]|$)/u;

const SCROLL_PLACES = new Set(["scrollLeft", "scrollTop"]);

const LATER = new Set([
  "catch",
  "finally",
  "requestIdleCallback",
  "setInterval",
  "setTimeout",
  "then",
]);

const NEXT_FRAME = new Set(["queueMicrotask", "requestAnimationFrame"]);

const HELPERS_FOLLOWED = 2;

function scrolls(node: Node): boolean {
  if (node.type === "CallExpression") return SCROLLS.test(calledName(node) ?? "");

  return node.type === "AssignmentExpression" && SCROLL_PLACES.has(memberName(node.left) ?? "");
}

const ASKED_PLACES = new Set([
  "aborted",
  "current",
  "scrollLeft",
  "scrollTop",
  "scrollX",
  "scrollY",
]);

const MOVEMENT = /moved/iu;

function asksOfItself(node: Node): boolean {
  if (node.type === "CallExpression") return MOVEMENT.test(calledName(node) ?? "");

  if (node.type === "MemberExpression") return ASKED_PLACES.has(memberName(node) ?? "");

  return node.type === "Identifier" && MOVEMENT.test(node.name);
}

function namesMember(node: Node): boolean {
  const { parent } = node;

  return parent?.type === "MemberExpression" && parent.property === node && !parent.computed;
}

function asksFirst(context: Context, test: Node): boolean {
  return ownNodes(test).some(
    (node) =>
      asksOfItself(node) ||
      (node.type === "Identifier" &&
        !namesMember(node) &&
        ownNodes(valueOf(context, node)).some((each) => asksOfItself(each))),
  );
}

function rootOf(node: Node): string | null {
  if (node.type === "MemberExpression") return rootOf(node.object);

  if (node.type === "ChainExpression") return rootOf(node.expression);

  return node.type === "Identifier" ? node.name : null;
}

function isNothing(node: Node): boolean {
  return (
    (node.type === "Literal" && node.value === null) ||
    (node.type === "Identifier" && node.name === "undefined")
  );
}

function onlyExists(test: Node, scrolled: ReadonlySet<string>): boolean {
  if (test.type === "UnaryExpression") return onlyExists(test.argument, scrolled);

  if (test.type === "LogicalExpression") {
    return onlyExists(test.left, scrolled) && onlyExists(test.right, scrolled);
  }

  if (test.type === "BinaryExpression") {
    if (isNothing(test.right)) return onlyExists(test.left, scrolled);

    return isNothing(test.left) && onlyExists(test.right, scrolled);
  }

  return (
    scrolled.has(rootOf(test) ?? "") &&
    ownNodes(test).every(
      (node) => node.type !== "CallExpression" && !SCROLL_PLACES.has(memberName(node) ?? ""),
    )
  );
}

function scrolledBy(node: Node): ReadonlySet<string> {
  const places =
    node.type === "AssignmentExpression"
      ? [node.left]
      : node.type === "CallExpression"
        ? [node.callee.type === "MemberExpression" ? node.callee.object : null, ...node.arguments]
        : [];

  return new Set(places.flatMap((place) => (place === null ? [] : (rootOf(place) ?? []))));
}

function isAsked(context: Context, node: Node, owner: FunctionNode): boolean {
  const scrolled = scrolledBy(node);
  const waited =
    bodyNodes(owner).findLast((each) => each.type === "AwaitExpression" && isBefore(each, node))
      ?.range[1] ?? owner.range[0];
  const asks = ({ test }: ESTree.IfStatement) =>
    test.range[1] >= waited && asksFirst(context, test) && !onlyExists(test, scrolled);

  for (let at = node.parent; at !== null && at !== owner; at = at.parent) {
    if (at.type === "IfStatement" && asks(at)) return true;
  }

  return bodyNodes(owner).some(
    (each) =>
      each.type === "IfStatement" && isBefore(each, node) && leaves(each.consequent) && asks(each),
  );
}

function scrollsBlindly(
  context: Context,
  owner: FunctionNode,
  nodes: ReadonlyArray<Node>,
  depth = HELPERS_FOLLOWED,
): Array<Node> {
  return nodes.filter((node) => {
    if (isAsked(context, node, owner)) return false;

    if (scrolls(node)) return true;

    if (node.type !== "CallExpression" || depth === 0) return false;

    const handed = NEXT_FRAME.has(calledName(node) ?? "") ? node.arguments[0] : node.callee;
    const helper = handed === undefined ? null : localFunction(context, handed);

    return (
      helper !== null && scrollsBlindly(context, helper, bodyNodes(helper), depth - 1).length > 0
    );
  });
}

function scrollsWhenCalled(context: Context, handed: Node): boolean {
  const callback = localFunction(context, handed);

  if (callback !== null) {
    return scrollsBlindly(context, callback, bodyNodes(callback)).length > 0;
  }

  const name = handed.type === "Identifier" ? handed.name : memberName(handed);

  return SCROLLS.test(name ?? "");
}

export const lateNavigationRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Refuse to change the address or scroll after a wait without asking where the person is now: a late answer then leaves the page they have opened, or the place they have scrolled to, since.",
    },
    messages: {
      scrolled:
        "The person can have scrolled while this waited, and this scrolls them back. Ask first whether they have moved, and leave the page where it is when they have.",
      late: "The person can have opened another page while this waited, and this moves them away from it. Compare the open page with the one this started on, through useLatest or the visit number, before the address changes.",
    },
    schema: [],
  },
  createOnce(context) {
    const scrolled = new Set<Node>();

    return {
      before() {
        scrolled.clear();
      },
      "Program:exit"() {
        for (const node of scrolled) context.report({ node, messageId: "scrolled" });
      },
      AwaitExpression(waited) {
        const owner = functionAround(waited);

        if (owner === null) return;

        const later = bodyNodes(owner).filter((node) => isBefore(waited, node));

        for (const node of scrollsBlindly(context, owner, later)) scrolled.add(node);
      },
      AssignmentExpression(assignment) {
        const { left } = assignment;
        const owner = functionAround(assignment);

        if (owner === null || !setsAddress(context, left)) return;

        const after = answeredAt(owner, assignment);

        if (after !== null && !isGuardedAfter(context, assignment, owner, after)) {
          context.report({ node: assignment, messageId: "late" });
        }
      },
      CallExpression(call) {
        if (LATER.has(calledName(call) ?? "")) {
          for (const handed of call.arguments) {
            if (scrollsWhenCalled(context, handed)) scrolled.add(call);
          }
        }

        const owner = functionAround(call);

        if (owner === null || !movesRoute(context, call)) return;

        const after = answeredAt(owner, call);

        if (after !== null && !isGuardedAfter(context, call, owner, after)) {
          context.report({ node: call, messageId: "late" });
        }
      },
    };
  },
});
