import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree } from "@oxlint/plugins";

import { calledAs, definitionOf, originalName } from "../shared/bindings.ts";
import { browserName, valueOf } from "../shared/browser-names.ts";
import {
  bodyNodes,
  calledName,
  functionAround,
  isBefore,
  memberName,
} from "../shared/node-walk.ts";
import type { FunctionNode, Node } from "../shared/node-walk.ts";
import { isGuardedAfter } from "../shared/state-setters.ts";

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

export const lateNavigationRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Refuse to change the address after a wait without asking where the person is now: a late answer then leaves the page they have opened since.",
    },
    messages: {
      late: "The person can have opened another page while this waited, and this moves them away from it. Compare the open page with the one this started on, through useLatest or the visit number, before the address changes.",
    },
    schema: [],
  },
  createOnce(context) {
    return {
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
