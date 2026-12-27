import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree } from "@oxlint/plugins";

import {
  ancestorsOf,
  calledName,
  functionAround,
  methodOf,
  receiverOf,
  unwrapped,
  variableOf,
} from "../shared/test-syntax.ts";

type Node = ESTree.Node;

const FAILS = new Set(["throws", "rejects"]);

const AT_MOST = new Set(["toBeLessThan", "toBeLessThanOrEqual"]);

const OTHER_BOUND = /^\)\.(?!not\b|toBeLessThan)/u;

const SKIPS = new Set(["skip", "skipIf", "runIf", "todo", "fixme"]);

const TESTS = /^(?:it|test|describe|suite|t|context|ctx|task)$/u;

const LEAST_STATUS = 100;

const IN_PAGE = new Set(["evaluate", "evaluateAll", "$eval", "$$eval"]);

function isEmptyValue(node: Node): boolean {
  if (node.type === "Literal") return node.value === 0 || node.value === "" || node.value === false;

  return node.type === "ArrayExpression" && node.elements.length === 0;
}

function isStatusTest(node: Node): boolean {
  if (node.type !== "BinaryExpression" || node.operator !== "===") return false;

  const { left, right } = node;

  return (
    right.type === "Literal" &&
    typeof right.value === "number" &&
    right.value >= LEAST_STATUS &&
    (left.type === "Identifier" || left.type === "MemberExpression")
  );
}

function isAsserted(node: Node): boolean {
  return ancestorsOf(node).some((each) => {
    if (each.type !== "CallExpression") return false;

    const receiver = receiverOf(each);

    return receiver?.type === "Identifier"
      ? receiver.name === "assert"
      : calledName(each) === "assert" || calledName(each) === "expect";
  });
}

function readsStatus(context: Context, answer: Node): boolean {
  const variable = variableOf(context, answer);

  if (variable === null) return false;

  return variable.references.some(({ identifier }) => {
    const { parent } = identifier;

    if (parent?.type === "MemberExpression" && parent.object === identifier) {
      return (
        parent.property.type === "Identifier" && ["status", "ok"].includes(parent.property.name)
      );
    }

    return parent?.type === "CallExpression" || parent?.type === "ReturnStatement";
  });
}

function answerOf(node: ESTree.CallExpression): Node | null {
  if (methodOf(node) === "json" && node.arguments.length === 0) {
    const receiver = receiverOf(node);

    return receiver === null ? null : unwrapped(receiver);
  }

  const [text] = node.arguments;
  const receiver = receiverOf(node);

  return methodOf(node) === "parse" &&
    receiver?.type === "Identifier" &&
    receiver.name === "JSON" &&
    text?.type === "MemberExpression" &&
    text.property.type === "Identifier" &&
    text.property.name === "body"
    ? text.object
    : null;
}

function isAnswer(context: Context, node: Node): boolean {
  if (node.type === "CallExpression") {
    return /^(?:get|post|put|patch|delete|fetch|request|send)$/u.test(calledName(node) ?? "");
  }

  const definition = variableOf(context, node)?.defs[0];

  return (
    definition?.type === "Variable" &&
    definition.node.type === "VariableDeclarator" &&
    definition.node.init !== null &&
    isAnswer(context, unwrapped(definition.node.init))
  );
}

export const testProofRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Refuse a test that can pass without proving anything: an unnamed error, a skip, either of two statuses, only an upper limit, an absent value read as zero, and an answer whose status nobody reads.",
    },
    messages: {
      anyError:
        "Any error passes this, also a mistyped name or statement. Pass a second argument that names the expected error.",
      skipped:
        "A skipped test proves nothing and looks green. Fail when a need of the test is missing, or delete the test.",
      eitherStatus:
        "This accepts two different answers, so it cannot show which one the code gives. Assert the one status that this case expects.",
      onlyAtMost:
        "Zero passes this limit too, also when the thing never ran. Assert the least count as well.",
      absent:
        "This turns a missing value into an empty one, so a check on it can pass when the thing does not exist. Fail when it is missing.",
      unreadStatus:
        "This reads the body of an answer without its status, so a refusal can pass for the expected answer. Assert the status first.",
    },
  },
  createOnce(context) {
    return {
      CallExpression(node) {
        const name = methodOf(node);
        const receiver = receiverOf(node);

        if (name === null || receiver === null) return;

        if (
          FAILS.has(name) &&
          receiver.type === "Identifier" &&
          receiver.name === "assert" &&
          node.arguments.length === 1
        ) {
          context.report({ node, messageId: "anyError" });
        }

        if (SKIPS.has(name) && receiver.type === "Identifier" && TESTS.test(receiver.name)) {
          context.report({ node, messageId: "skipped" });
        }

        if (AT_MOST.has(name) && calledName(receiver) === "expect") {
          const [subject] = receiver.type === "CallExpression" ? receiver.arguments : [];
          const around = functionAround(node);

          if (subject?.type === "CallExpression" && around !== null) {
            const parts = context.sourceCode
              .getText(around)
              .split(`expect(${context.sourceCode.getText(subject)}`);

            if (!parts.slice(1).some((part) => OTHER_BOUND.test(part))) {
              context.report({ node, messageId: "onlyAtMost" });
            }
          }
        }

        const answer = answerOf(node);

        if (answer === null || !isAnswer(context, answer)) return;

        if (answer.type === "CallExpression" || !readsStatus(context, answer)) {
          context.report({ node, messageId: "unreadStatus" });
        }
      },
      LogicalExpression(node) {
        if (
          node.operator === "||" &&
          isStatusTest(node.left) &&
          isStatusTest(node.right) &&
          isAsserted(node)
        ) {
          context.report({ node, messageId: "eitherStatus" });
        }

        if (node.operator !== "??" || node.left.type !== "ChainExpression") return;

        if (!isEmptyValue(node.right)) return;

        const { parent } = node;

        const isReturned =
          parent.type === "ReturnStatement" ||
          (parent.type === "ArrowFunctionExpression" && parent.body === node);

        const isInPage = ancestorsOf(node).some((each) => IN_PAGE.has(methodOf(each) ?? ""));

        if (isReturned || isInPage) context.report({ node, messageId: "absent" });
      },
    };
  },
});
