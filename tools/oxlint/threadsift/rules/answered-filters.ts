import { defineRule } from "@oxlint/plugins";
import type { Context } from "@oxlint/plugins";

import { isFunction, memberName, nodesIn } from "../shared/node-walk.ts";
import type { Node } from "../shared/node-walk.ts";

const CONTROL = /^(?:filters|query|search|sort)$|(?:Filters|Query|Search|Sort)$/u;

function readyState(test: Node): string | null {
  if (test.type !== "BinaryExpression" || test.operator !== "===") return null;

  const { left, right } = test;

  return memberName(left) === "status" &&
    left.type === "MemberExpression" &&
    left.object.type === "Identifier" &&
    right.type === "Literal" &&
    right.value === "ready"
    ? left.object.name
    : null;
}

function readsAnswer(argument: Node, state: string): boolean {
  if (argument.type === "MemberExpression") return readsAnswer(argument.object, state);

  return argument.type === "Identifier" && argument.name === state;
}

function reportMixed(context: Context, branch: Node, state: string): void {
  for (const node of nodesIn(branch, (inner) => !isFunction(inner))) {
    if (node.type !== "CallExpression") continue;

    const live = node.arguments.find(
      (argument) => argument.type === "Identifier" && CONTROL.test(argument.name),
    );

    if (live !== undefined && node.arguments.some((argument) => readsAnswer(argument, state))) {
      context.report({ node: live, messageId: "live" });
    }
  }
}

export const answeredFiltersRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Refuse to describe an answer with the filters of the screen: while the next answer is on its way, the words name filters that the rows on screen were not read for.",
    },
    messages: {
      live: "This joins the answer on screen with the filters as they are typed now, and the next answer is not here yet. Keep the filters of the request in the ready state and read them from there, such as list.filters.",
    },
    schema: [],
  },
  createOnce(context) {
    return {
      ConditionalExpression({ test, consequent }) {
        const state = readyState(test);

        if (state !== null) reportMixed(context, consequent, state);
      },
      IfStatement({ test, consequent }) {
        const state = readyState(test);

        if (state !== null) reportMixed(context, consequent, state);
      },
    };
  },
});
