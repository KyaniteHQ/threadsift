import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree } from "@oxlint/plugins";

import { definitionOf } from "../shared/bindings.ts";
import { isFunction, memberName, nodesIn, ownNodes } from "../shared/node-walk.ts";
import type { Node } from "../shared/node-walk.ts";
import { awaitedInitOf, isUpdate, setterOf } from "../shared/state-setters.ts";
import { functionText, importedFrom, requestOf, settledCall } from "../shared/web-requests.ts";

const PARSES = /\b(?:parsedFrom|parsedBody|resultFrom|parsedOrNull)\(|Schema\.parse/u;

type Identifier = Extract<Node, { type: "Identifier" }>;

function names(node: Node, name: string): boolean {
  return [...nodesIn(node)].some((each) => each.type === "Identifier" && each.name === name);
}

function lastReturned(statement: Node): ESTree.ReturnStatement | null {
  const last = statement.type === "BlockStatement" ? statement.body.at(-1) : statement;

  return last?.type === "ReturnStatement" ? last : null;
}

function refusedResponse(test: Node): string | null {
  for (const node of ownNodes(test)) {
    if (
      node.type === "UnaryExpression" &&
      node.operator === "!" &&
      node.argument.type === "MemberExpression" &&
      memberName(node.argument) === "ok" &&
      node.argument.object.type === "Identifier"
    ) {
      return node.argument.object.name;
    }
  }

  return null;
}

function comparedWith(test: Node, matches: (literal: unknown) => boolean): Identifier | null {
  return test.type === "BinaryExpression" &&
    test.operator === "===" &&
    test.left.type === "Identifier" &&
    test.right.type === "Literal" &&
    matches(test.right.value)
    ? test.left
    : null;
}

function mergedAnswer(test: Node): Identifier | null {
  if (test.type !== "LogicalExpression" || test.operator !== "||") return null;

  const unknown = comparedWith(test.left, (value) => value === null);
  const refused = comparedWith(test.right, (value) => typeof value === "string");

  return unknown !== null && unknown.name === refused?.name ? unknown : null;
}

function silentChoice(context: Context, call: ESTree.CallExpression): Node | null {
  const [update] = call.arguments;

  if (setterOf(context, call.callee) === null || update === undefined || !isUpdate(update)) {
    return null;
  }

  const [now] = isFunction(update) ? update.params : [];

  if (!isFunction(update) || update.body === null || now?.type !== "Identifier") return null;

  return (
    ownNodes(update.body).find(
      (node) =>
        node.type === "ConditionalExpression" &&
        node.consequent.type === "Identifier" &&
        node.consequent.name === now.name &&
        ownNodes(node.test).some((each) => each.type === "Literal" && each.value === "failed"),
    ) ?? null
  );
}

function dropsBody(context: Context, statement: ESTree.ExpressionStatement): boolean {
  if (statement.expression.type !== "AwaitExpression") return false;

  const { call } = settledCall(statement.expression.argument);

  if (call?.callee.type !== "Identifier" || requestOf(context, call) !== "write") return false;

  const imported = importedFrom(context, definitionOf(context, call.callee));

  return imported !== null && PARSES.test(functionText(imported.file, imported.name) ?? "");
}

export const wholeAnswerRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Refuse code that throws away what an answer says: the reason of a refusal, a result that is unknown, the body a write was asked for, or the news that a read failed.",
    },
    messages: {
      refusal:
        "This gives the same result for every refusal and does not look at the response, so the screen cannot tell a wrong input from a server that is down. Choose the result from response.status or from the code in the body.",
      merged:
        "This treats an answer that never came like an answer that says no: the write may have worked. Give the unknown result its own branch and its own result.",
      silent:
        "This keeps the state as it is when the read has failed, so the screen shows old content as if it were current. Mark the kept content as stale or failed.",
      discarded:
        "This write answers with a body that says what happened, and the caller throws it away. Use the answer, or call a request that expects no body.",
    },
    schema: [],
  },
  createOnce(context) {
    return {
      IfStatement(node) {
        const returned = lastReturned(node.consequent);

        if (returned?.argument === null || returned?.argument === undefined) return;

        const response = refusedResponse(node.test);

        if (response !== null && !names(node.consequent, response)) {
          context.report({ node: returned, messageId: "refusal" });
        }

        const merged = mergedAnswer(node.test);

        if (
          merged !== null &&
          awaitedInitOf(context, merged) !== null &&
          returned.argument.type !== "Literal" &&
          !names(returned.argument, merged.name)
        ) {
          context.report({ node, messageId: "merged" });
        }
      },
      CallExpression(call) {
        const node = silentChoice(context, call);

        if (node !== null) context.report({ node, messageId: "silent" });
      },
      ExpressionStatement(statement) {
        if (dropsBody(context, statement)) {
          context.report({ node: statement, messageId: "discarded" });
        }
      },
    };
  },
});
