import { defineRule } from "@oxlint/plugins";
import type { ESTree } from "@oxlint/plugins";

import { calledName } from "../shared/node-walk.ts";
import type { Node } from "../shared/node-walk.ts";

function settled(node: ESTree.ImportExpression): Readonly<{ last: Node; caught: boolean }> {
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

function isKept({ parent }: Node): boolean {
  if (parent === null) return false;

  if (parent.type === "AssignmentExpression" || parent.type === "VariableDeclarator") return true;

  return (
    parent.type === "ExpressionStatement" ||
    parent.type === "UnaryExpression" ||
    (parent.type === "CallExpression" &&
      parent.callee.type === "Identifier" &&
      parent.callee.name === "use")
  );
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
