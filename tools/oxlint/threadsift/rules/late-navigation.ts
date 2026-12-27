import { readFileSync } from "node:fs";

import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree } from "@oxlint/plugins";

import { calledAs, definitionOf, originalName } from "../shared/bindings.ts";
import { browserName, valueOf } from "../shared/browser-names.ts";
import {
  bodyNodes,
  calledName,
  functionAround,
  isBefore,
  isFunction,
  leaves,
  memberName,
  ownNodes,
} from "../shared/node-walk.ts";
import type { FunctionNode, Node } from "../shared/node-walk.ts";
import { isGuardedAfter } from "../shared/state-setters.ts";
import { localFunction } from "../shared/web-requests.ts";

const CALL_DEPTH = 2;

const ROUTING = new URL("../../../../web/src/base/routing.ts", import.meta.url);

const METHODS = /^ {2}readonly (\w+): \(([^)]*)\) => void;$/gmu;

const METHODS_WITHOUT_VISIT = new Map(
  [...readFileSync(ROUTING, "utf8").matchAll(METHODS)].flatMap(([, name = "", given = ""]) =>
    /\bvisit\b/u.test(given) ? [] : [[name, given.split(":").length - 1] as const],
  ),
);

if (METHODS_WITHOUT_VISIT.size === 0) {
  throw new Error(
    "web/src/base/routing.ts declares no Route method: read them from their new home",
  );
}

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

const SCROLL_CALLS = new Set(["scrollBy", "scrollIntoView", "scrollTo"]);

function scrolls(node: Node): boolean {
  if (node.type === "CallExpression") {
    return node.callee.type === "MemberExpression" && SCROLL_CALLS.has(calledName(node) ?? "");
  }

  return node.type === "AssignmentExpression" && memberName(node.left) === "scrollTop";
}

function asksWhereNow(test: Node): boolean {
  return ownNodes(test).some(
    (node) => node.type === "CallExpression" || memberName(node) === "current",
  );
}

function isAsked(call: Node, owner: FunctionNode): boolean {
  for (let at = call.parent; at !== null && at !== owner; at = at.parent) {
    if (at.type === "IfStatement" && asksWhereNow(at.test)) return true;
  }

  return bodyNodes(owner).some(
    (node) =>
      node.type === "IfStatement" &&
      isBefore(node, call) &&
      leaves(node.consequent) &&
      asksWhereNow(node.test),
  );
}

function lateScroll(context: Context, owner: FunctionNode, depth: number): Node | null {
  for (const node of bodyNodes(owner)) {
    if (isAsked(node, owner)) continue;

    if (scrolls(node)) return node;

    const called = node.type === "CallExpression" ? localFunction(context, node.callee) : null;

    if (called !== null && depth > 0 && lateScroll(context, called, depth - 1) !== null) {
      return node;
    }
  }

  return null;
}

export const lateNavigationRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Refuse to change the address after a wait without asking where the person is now: a late answer then leaves the page they have opened since.",
    },
    messages: {
      scrolled:
        "The person can have scrolled while this waited, and this scrolls them back. Ask first whether they have moved, as waitForFonts in web/src/reader/use-reading-place.ts does.",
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
      ExpressionStatement({ expression }) {
        const promise = expression.type === "UnaryExpression" ? expression.argument : expression;

        if (promise.type !== "CallExpression" || calledName(promise) !== "then") return;

        const [callback] = promise.arguments;

        if (callback === undefined) return;

        const owner = isFunction(callback) ? callback : localFunction(context, callback);
        const node = owner === null ? null : lateScroll(context, owner, CALL_DEPTH);

        if (node !== null) context.report({ node, messageId: "scrolled" });
      },
      AwaitExpression(waited) {
        const owner = functionAround(waited);

        if (owner === null) return;

        const node = bodyNodes(owner).find(
          (each) => isBefore(waited, each) && scrolls(each) && !isAsked(each, owner),
        );

        if (node !== undefined) scrolled.add(node);
      },
      "Program:exit"() {
        for (const node of scrolled) context.report({ node, messageId: "scrolled" });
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
