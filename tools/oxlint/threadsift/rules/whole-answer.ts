import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree } from "@oxlint/plugins";

import { definitionOf } from "../shared/bindings.ts";
import { calledName, isFunction } from "../shared/node-walk.ts";
import type { Node } from "../shared/node-walk.ts";
import {
  answersNothing,
  importedFrom,
  mentions,
  requestOf,
  settledCall,
} from "../shared/web-requests.ts";

const PARSES = /\b(?:parsedFrom|parsedBody|resultFrom|parsedOrNull|safeParse|parse)\(|\.json\(\)/u;

type Identifier = Extract<Node, { type: "Identifier" }>;

function answerDropped(expression: Node): boolean {
  if (expression.type === "AwaitExpression" || expression.type === "UnaryExpression") {
    return answerDropped(expression.argument);
  }

  if (expression.type !== "CallExpression" || expression.callee.type !== "MemberExpression") {
    return true;
  }

  const name = calledName(expression);
  const [next] = expression.arguments;

  if (name === "then" && (next === undefined || !isFunction(next) || next.params.length > 0)) {
    return false;
  }

  return answerDropped(expression.callee.object);
}

function promiseOf(expression: Node): Node {
  return expression.type === "AwaitExpression" || expression.type === "UnaryExpression"
    ? promiseOf(expression.argument)
    : expression;
}

function tellsResult(context: Context, callee: Identifier): boolean {
  const imported = importedFrom(context, definitionOf(context, callee));

  return (
    imported !== null &&
    mentions(imported.file, imported.name, PARSES) &&
    !answersNothing(imported.file, imported.name)
  );
}

function dropsBody(context: Context, { expression }: ESTree.ExpressionStatement): boolean {
  const { call } = settledCall(promiseOf(expression));

  return (
    call?.callee.type === "Identifier" &&
    requestOf(context, call) === "write" &&
    tellsResult(context, call.callee) &&
    answerDropped(expression)
  );
}

export const wholeAnswerRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Refuse a write whose answer says what happened and whose caller throws that answer away.",
    },
    messages: {
      discarded:
        "This write answers with a body that says what happened, and the caller throws it away. Use the answer, or call a request that expects no body.",
    },
    schema: [],
  },
  createOnce(context) {
    return {
      ExpressionStatement(statement) {
        if (dropsBody(context, statement)) {
          context.report({ node: statement, messageId: "discarded" });
        }
      },
    };
  },
});
