import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree } from "@oxlint/plugins";

import { definitionOf } from "../shared/bindings.ts";
import { valueOf } from "../shared/browser-names.ts";
import {
  bodyNodes,
  calledName,
  functionAround,
  isBefore,
  isFunction,
  leaves,
  memberName,
  nodesIn,
  unwrapped,
} from "../shared/node-walk.ts";
import type { FunctionNode, Node } from "../shared/node-walk.ts";
import { awaitedInitOf } from "../shared/state-setters.ts";
import {
  answersNothing,
  importedFrom,
  mentions,
  requestOf,
  settledCall,
} from "../shared/web-requests.ts";

const PARSES = /\b(?:parsedFrom|parsedBody|resultFrom|parsedOrNull|safeParse|parse)\(|\.json\(\)/u;

const CONSTANT = /^[A-Z][A-Z\d_]*$/u;

type Identifier = Extract<Node, { type: "Identifier" }>;

function names(node: Node, name: string): boolean {
  return [...nodesIn(node)].some((each) => each.type === "Identifier" && each.name === name);
}

function isSuccess(value: unknown): boolean {
  return typeof value === "number" && value >= 200 && value < 300;
}

function responseIn(node: Node, member: "ok" | "status"): string | null {
  return node.type === "MemberExpression" &&
    memberName(node) === member &&
    node.object.type === "Identifier"
    ? node.object.name
    : null;
}

function testedResponse(test: Node, refused: boolean): string | null {
  if (test.type === "UnaryExpression" && test.operator === "!") {
    return testedResponse(test.argument, !refused);
  }

  if (test.type === "LogicalExpression" && refused) {
    return testedResponse(test.left, true) ?? testedResponse(test.right, true);
  }

  if (test.type === "BinaryExpression") {
    return refused &&
      test.operator === "!==" &&
      test.right.type === "Literal" &&
      isSuccess(test.right.value)
      ? responseIn(test.left, "status")
      : null;
  }

  return refused ? null : responseIn(test, "ok");
}

function isResult(context: Context, given: Node): boolean {
  const node = unwrapped(given);

  if (node.type === "Identifier") {
    return CONSTANT.test(node.name) || valueOf(context, node).type === "ObjectExpression";
  }

  return (
    node.type === "ObjectExpression" || (node.type === "Literal" && typeof node.value === "string")
  );
}

function resultAtEnd(statement: Node | null): ESTree.ReturnStatement | null {
  const last = statement?.type === "BlockStatement" ? statement.body.at(-1) : statement;

  return last?.type === "ReturnStatement" ? last : null;
}

function hidesRefusal(context: Context, result: Node | null, response: string | null): boolean {
  return (
    result !== null && response !== null && isResult(context, result) && !names(result, response)
  );
}

function collapsedBranch(context: Context, { test, consequent, alternate }: ESTree.IfStatement) {
  const refused = resultAtEnd(consequent)?.argument ?? null;
  const response = testedResponse(test, true);

  if (hidesRefusal(context, refused, response) && response !== null) {
    return names(consequent, response) ? null : refused;
  }

  const otherwise = resultAtEnd(alternate)?.argument ?? null;

  return hidesRefusal(context, otherwise, testedResponse(test, false)) ? otherwise : null;
}

function collapsedAfter(context: Context, branch: ESTree.IfStatement): Node | null {
  const { parent, test, consequent } = branch;
  const response = testedResponse(test, false);

  if (response === null || parent.type !== "BlockStatement" || !leaves(consequent)) return null;

  const rest = parent.body.filter((each) => isBefore(branch, each));
  const result = resultAtEnd(rest.at(-1) ?? null)?.argument ?? null;

  return hidesRefusal(context, result, response) && !rest.some((each) => names(each, response))
    ? result
    : null;
}

function collapsedCase(context: Context, { discriminant, cases }: ESTree.SwitchStatement) {
  const response = responseIn(discriminant, "status");
  const tellsApart = cases.some(({ test }) => test?.type === "Literal" && !isSuccess(test.value));
  const otherwise = cases.find(({ test }) => test === null)?.consequent.at(-1) ?? null;
  const result = resultAtEnd(otherwise)?.argument ?? null;

  return !tellsApart && hidesRefusal(context, result, response) ? result : null;
}

function isNothing(node: Node): boolean {
  return (
    (node.type === "Literal" && node.value === null) ||
    (node.type === "Identifier" && node.name === "undefined")
  );
}

function asksNothing(node: Node, name: string): boolean {
  if (node.type === "UnaryExpression" && node.operator === "!") {
    return node.argument.type === "Identifier" && node.argument.name === name;
  }

  return (
    node.type === "BinaryExpression" &&
    node.left.type === "Identifier" &&
    node.left.name === name &&
    isNothing(node.right)
  );
}

function asksUnknownAlone(owner: FunctionNode, name: string): boolean {
  return bodyNodes(owner).some((node) => {
    if (node.type === "SwitchStatement") {
      return node.cases.some(
        ({ test, consequent }) => test !== null && isNothing(test) && consequent.length > 0,
      );
    }

    if (node.type !== "IfStatement" && node.type !== "ConditionalExpression") return false;

    return (
      asksNothing(node.test, name) || (node.test.type === "Identifier" && node.test.name === name)
    );
  });
}

function endsInResult(node: Node, answer: string): boolean {
  let at: Node | null = node;

  while (at !== null && !isFunction(at)) {
    if (at.type === "ReturnStatement") return true;

    if (at.type === "IfStatement" || at.type === "SwitchStatement") {
      const branch = at.type === "IfStatement" ? at.consequent : null;
      const result = branch === null ? null : (resultAtEnd(branch)?.argument ?? null);

      return (
        at.type === "SwitchStatement" ||
        (result !== null &&
          !isNothing(result) &&
          result.type !== "Literal" &&
          !names(result, answer))
      );
    }

    if (at.type === "VariableDeclarator" && at.id.type === "Identifier") {
      const { name } = at.id;
      const owner = functionAround(at);

      return (
        owner !== null &&
        bodyNodes(owner).some(
          (each) =>
            each.type === "ReturnStatement" &&
            each.argument?.type === "ConditionalExpression" &&
            names(each.argument.test, name),
        )
      );
    }

    at = at.parent;
  }

  return false;
}

function failsAsNothing({ parent }: Node): boolean {
  return (
    parent?.type === "VariableDeclarator" &&
    parent.init !== null &&
    [...nodesIn(parent.init)].some((node) => {
      const [answered] = node.type === "CallExpression" ? node.arguments.slice(-1) : [];

      return (
        node.type === "CallExpression" &&
        /^(?:catch|then)$/u.test(calledName(node) ?? "") &&
        answered !== undefined &&
        isFunction(answered) &&
        answered.body !== null &&
        isNothing(answered.body)
      );
    })
  );
}

function mergedWithRefusal(node: Node, name: string, failed: boolean): boolean {
  if (node.type === "LogicalExpression" && node.operator === "||") {
    const sides = [node.left, node.right];

    return (
      sides.some((side) => asksNothing(side, name)) &&
      sides.some((side) => !asksNothing(side, name) && names(side, name))
    );
  }

  if (node.type === "SwitchStatement") {
    return (
      node.discriminant.type === "Identifier" &&
      node.discriminant.name === name &&
      node.cases.some(
        ({ test, consequent }, at) =>
          test !== null &&
          pairOf(node, at).some((each) => isNothing(each)) &&
          pairOf(node, at).some((each) => !isNothing(each)) &&
          consequent.length === 0,
      )
    );
  }

  return (
    failed &&
    node.type === "MemberExpression" &&
    node.optional &&
    node.object.type === "Identifier" &&
    node.object.name === name
  );
}

function pairOf({ cases: all }: ESTree.SwitchStatement, at: number): ReadonlyArray<Node> {
  return [all[at]?.test, all[at + 1]?.test].filter((test) => test !== undefined && test !== null);
}

function mergedUnknown(context: Context, { id }: ESTree.VariableDeclarator): Node | null {
  const owner = id.type === "Identifier" ? functionAround(id) : null;

  if (id.type !== "Identifier" || owner === null || awaitedInitOf(context, id) === null) {
    return null;
  }

  if (asksUnknownAlone(owner, id.name)) return null;

  return (
    bodyNodes(owner).find(
      (node) =>
        isBefore(id, node) &&
        mergedWithRefusal(node, id.name, failsAsNothing(id)) &&
        endsInResult(node, id.name),
    ) ?? null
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
        "Refuse code that throws away what an answer says: the reason of a refusal, a result that is unknown, or the body a write was asked for.",
    },
    messages: {
      refusal:
        "This gives the same result for every refusal and does not look at the response, so the screen cannot tell a wrong input from a server that is down. Choose the result from response.status or from the code in the body.",
      merged:
        "This treats an answer that never came like an answer that says no: the write may have worked. Give the unknown result its own branch and its own result.",
      discarded:
        "This write answers with a body that says what happened, and the caller throws it away. Use the answer, or call a request that expects no body.",
    },
    schema: [],
  },
  createOnce(context) {
    return {
      IfStatement(branch) {
        const node = collapsedBranch(context, branch) ?? collapsedAfter(context, branch);

        if (node !== null) context.report({ node, messageId: "refusal" });
      },
      ConditionalExpression({ test, consequent, alternate }) {
        const node = testedResponse(test, true) === null ? alternate : consequent;
        const response = testedResponse(test, true) ?? testedResponse(test, false);

        if (hidesRefusal(context, node, response)) {
          context.report({ node, messageId: "refusal" });
        }
      },
      SwitchStatement(choice) {
        const node = collapsedCase(context, choice);

        if (node !== null) context.report({ node, messageId: "refusal" });
      },
      VariableDeclarator(answer) {
        const node = mergedUnknown(context, answer);

        if (node !== null) context.report({ node, messageId: "merged" });
      },
      ExpressionStatement(statement) {
        if (dropsBody(context, statement)) {
          context.report({ node: statement, messageId: "discarded" });
        }
      },
    };
  },
});
