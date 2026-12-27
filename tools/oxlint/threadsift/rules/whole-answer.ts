import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree } from "@oxlint/plugins";

import { definitionOf } from "../shared/bindings.ts";
import {
  calledName,
  isBefore,
  isFunction,
  leaves,
  memberName,
  nodesIn,
  ownNodes,
} from "../shared/node-walk.ts";
import type { Node } from "../shared/node-walk.ts";
import { awaitedInitOf, isUpdate, setterOf } from "../shared/state-setters.ts";
import { functionText, importedFrom, requestOf, settledCall } from "../shared/web-requests.ts";

const PARSES = /\b(?:parsedFrom|parsedBody|resultFrom|parsedOrNull)\(|Schema\.parse/u;

const SUCCESS: ReadonlySet<unknown> = new Set([200, 201, 202, 204]);

type Identifier = Extract<Node, { type: "Identifier" }>;

function names(node: Node, name: string): boolean {
  return [...nodesIn(node)].some((each) => each.type === "Identifier" && each.name === name);
}

function lastReturned(statement: Node): ESTree.ReturnStatement | null {
  const last = statement.type === "BlockStatement" ? statement.body.at(-1) : statement;

  return last?.type === "ReturnStatement" ? last : null;
}

function responseIn(node: Node, member: "ok" | "status"): string | null {
  return node.type === "MemberExpression" &&
    memberName(node) === member &&
    node.object.type === "Identifier"
    ? node.object.name
    : null;
}

function refusedResponse(test: Node): string | null {
  for (const node of ownNodes(test)) {
    if (node.type === "UnaryExpression" && node.operator === "!") {
      const response = responseIn(node.argument, "ok");

      if (response !== null) return response;
    }

    if (
      node.type === "BinaryExpression" &&
      node.operator === "!==" &&
      node.right.type === "Literal" &&
      SUCCESS.has(node.right.value)
    ) {
      const response = responseIn(node.left, "status");

      if (response !== null) return response;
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

const isUnknown = (value: unknown): boolean => value === null;

const isRefusal = (value: unknown): boolean => typeof value === "string";

function mergedAnswer(test: Node): Identifier | null {
  if (test.type !== "LogicalExpression" || test.operator !== "||") return null;

  const sides = [test.left, test.right];
  const unknown = sides.map((side) => comparedWith(side, isUnknown)).find((side) => side !== null);
  const refused = sides.map((side) => comparedWith(side, isRefusal)).find((side) => side !== null);

  return unknown !== undefined && unknown.name === refused?.name ? unknown : null;
}

function mergedCases({ discriminant, cases }: ESTree.SwitchStatement): Identifier | null {
  if (discriminant.type !== "Identifier") return null;

  const merged = cases.some(({ test }, at) => {
    const pair = [test, cases[at + 1]?.test];
    const shares = cases[at]?.consequent.length === 0;
    const values = pair.map((each) => (each?.type === "Literal" ? each.value : undefined));

    return (
      shares && values.some((value) => isUnknown(value)) && values.some((value) => isRefusal(value))
    );
  });

  return merged ? discriminant : null;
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

function leavesSilently(context: Context, { test, consequent }: ESTree.IfStatement): boolean {
  if (
    test.type !== "BinaryExpression" ||
    test.operator !== "===" ||
    test.right.type !== "Literal" ||
    test.right.value !== "failed" ||
    test.left.type !== "MemberExpression" ||
    test.left.object.type !== "Identifier"
  ) {
    return false;
  }

  const last = consequent.type === "BlockStatement" ? consequent.body : [consequent];
  const [only] = last;

  return (
    last.length === 1 &&
    only?.type === "ReturnStatement" &&
    only.argument === null &&
    awaitedInitOf(context, test.left.object) !== null
  );
}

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

function dropsBody(context: Context, { expression }: ESTree.ExpressionStatement): boolean {
  const { call } = settledCall(promiseOf(expression));

  if (call?.callee.type !== "Identifier" || requestOf(context, call) !== "write") return false;

  const imported = importedFrom(context, definitionOf(context, call.callee));

  return (
    imported !== null &&
    PARSES.test(functionText(imported.file, imported.name) ?? "") &&
    answerDropped(expression)
  );
}

function hidesRefusal({ test, alternate }: ESTree.ConditionalExpression): boolean {
  const response = responseIn(test, "ok");

  return response !== null && alternate.type === "ObjectExpression" && !names(alternate, response);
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
      ReturnStatement(returned) {
        const { argument, parent } = returned;

        if (argument?.type !== "ObjectExpression" || parent.type !== "BlockStatement") return;

        for (const each of parent.body) {
          const response =
            each.type === "IfStatement" && leaves(each.consequent)
              ? responseIn(each.test, "ok")
              : null;

          if (response !== null && isBefore(each, returned) && !names(argument, response)) {
            context.report({ node: returned, messageId: "refusal" });
          }
        }
      },
      IfStatement(node) {
        if (leavesSilently(context, node)) context.report({ node, messageId: "silent" });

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
      ConditionalExpression(choice) {
        if (hidesRefusal(choice)) context.report({ node: choice.alternate, messageId: "refusal" });
      },
      SwitchStatement(node) {
        const merged = mergedCases(node);

        if (merged !== null && awaitedInitOf(context, merged) !== null) {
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
