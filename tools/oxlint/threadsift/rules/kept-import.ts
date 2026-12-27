import { defineRule } from "@oxlint/plugins";

import { calledName } from "../shared/node-walk.ts";
import type { Node } from "../shared/node-walk.ts";

function settled(node: Node): Readonly<{ last: Node; caught: boolean }> {
  let last: Node = node;
  let caught = false;

  for (;;) {
    const member: Node | null = last.parent;
    const call: Node | null = member === null ? null : member.parent;

    if (
      member?.type !== "MemberExpression" ||
      member.object !== last ||
      call?.type !== "CallExpression" ||
      call.callee !== member
    ) {
      return { last, caught };
    }

    const name = calledName(call);

    caught ||= name === "catch" || (name === "then" && call.arguments.length > 1);
    last = call;
  }
}

const JOINS = new Set(["all", "allSettled", "any", "race"]);

const KEEPS = new Set(["add", "push", "set", "use"]);

const HOLDS = new Set([
  "AssignmentExpression",
  "ExpressionStatement",
  "Property",
  "PropertyDefinition",
  "UnaryExpression",
  "VariableDeclarator",
]);

const CARRIES = new Set(["ArrayExpression", "ConditionalExpression", "LogicalExpression"]);

function isKept(node: Node): boolean {
  const { parent } = node;

  if (parent === null) return false;

  if (HOLDS.has(parent.type)) return true;

  if (CARRIES.has(parent.type)) return isKept(parent);

  if (parent.type !== "CallExpression" || parent.callee === node) return false;

  const name = calledName(parent) ?? "";

  if (!JOINS.has(name)) return KEEPS.has(name);

  const { last, caught } = settled(parent);

  return !caught && isKept(last);
}

export const keptImportRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Refuse a kept or floating import() whose failure nobody handles: a chunk that fails to load once stays failed for as long as the promise is kept.",
    },
    messages: {
      unhandled:
        "This import() is kept or left alone, and nothing handles its failure, so one failed download breaks this part until the page reloads. Give it a second callback in then, or a catch, that answers a failed state the screen can show.",
    },
    schema: [],
  },
  createOnce(context) {
    return {
      ImportExpression(node) {
        const { last, caught } = settled(node);

        if (!caught && isKept(last)) context.report({ node, messageId: "unhandled" });
      },
    };
  },
});
