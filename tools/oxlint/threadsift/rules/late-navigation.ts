import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree } from "@oxlint/plugins";

import { definitionOf } from "../shared/bindings.ts";
import {
  bodyNodes,
  calledName,
  functionAround,
  isBefore,
  isFunction,
  leaves,
  memberName,
  ownNodes,
  textOf,
} from "../shared/node-walk.ts";
import type { FunctionNode, Node } from "../shared/node-walk.ts";
import { isGuardedAfter } from "../shared/state-setters.ts";
import { localFunction } from "../shared/web-requests.ts";

const CALL_DEPTH = 2;

const MOVES = new Set(["go", "leave", "navigate", "open", "replace"]);

const ROUTE = /navigat|route/iu;

function movesRoute(context: Context, { callee }: ESTree.CallExpression): boolean {
  if (callee.type === "MemberExpression") {
    return MOVES.has(memberName(callee) ?? "") && ROUTE.test(textOf(context, callee.object));
  }

  if (callee.type !== "Identifier" || !MOVES.has(callee.name)) return false;

  const node = definitionOf(context, callee)?.node;

  return (
    node?.type === "VariableDeclarator" &&
    node.init !== null &&
    ROUTE.test(textOf(context, node.init))
  );
}

function answeredAt(owner: FunctionNode, call: ESTree.CallExpression): number | null {
  const awaited = bodyNodes(owner).findLast(
    (node) => node.type === "AwaitExpression" && isBefore(node, call),
  );

  if (awaited !== undefined) return awaited.range[1];

  const user = owner.parent;

  return user?.type === "CallExpression" &&
    user.callee !== owner &&
    user.parent.type === "AwaitExpression"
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
    return {
      ExpressionStatement({ expression }) {
        const promise = expression.type === "UnaryExpression" ? expression.argument : expression;

        if (promise.type !== "CallExpression" || calledName(promise) !== "then") return;

        const [callback] = promise.arguments;

        if (callback === undefined) return;

        const owner = isFunction(callback) ? callback : localFunction(context, callback);
        const node = owner === null ? null : lateScroll(context, owner, CALL_DEPTH);

        if (node !== null) context.report({ node, messageId: "scrolled" });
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
