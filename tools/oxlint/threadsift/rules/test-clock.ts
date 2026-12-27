import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree } from "@oxlint/plugins";

import {
  ancestorsOf,
  calledName,
  functionAround,
  initOf,
  methodOf,
  receiverOf,
} from "../shared/test-syntax.ts";

type Node = ESTree.Node;

const CLOCKS = new Set(["Date", "performance"]);

const NOW = /\b(?:Date|performance)\.now\(\)/u;

const ASSERTS = /^(?:assert|expect|ok|equal)$/u;

const AT_MOST = new Set(["toBeLessThan", "toBeLessThanOrEqual"]);

const COLLECTS = /^(?:describe|suite)$/u;

function isNow(node: Node): node is ESTree.CallExpression {
  if (node.type !== "CallExpression" || methodOf(node) !== "now") return false;

  const receiver = receiverOf(node);

  return receiver?.type === "Identifier" && CLOCKS.has(receiver.name);
}

function runsAtCollection(node: Node): boolean {
  const around = functionAround(node);
  const above = ancestorsOf(node);
  const inside = around === null ? above : above.slice(0, above.indexOf(around));

  if (inside.some((each) => each.type === "PropertyDefinition" && !each.static)) return false;

  if (around === null) return true;

  const call = around.parent;
  const outer = call?.type === "CallExpression" ? call.callee : null;
  const name = outer?.type === "MemberExpression" ? outer.object : outer;

  return name?.type === "Identifier" && COLLECTS.test(name.name) && runsAtCollection(around);
}

function isWholeValue(node: Node): boolean {
  const { parent } = node;

  if (parent?.type === "TemplateLiteral") {
    return parent.quasis.every(({ value }) => !/\s/u.test(value.raw));
  }

  return (
    parent?.type === "ReturnStatement" ||
    parent?.type === "VariableDeclarator" ||
    (parent?.type === "ArrowFunctionExpression" && parent.body === node)
  );
}

function isText(node: Node): Node | null {
  const { parent } = node;

  if (parent?.type === "TemplateLiteral") return node;

  if (parent?.type === "CallExpression" && calledName(parent) === "String") return parent;

  if (parent?.type === "MemberExpression" && methodOf(parent.parent) === "toString") {
    return parent.parent;
  }

  return null;
}

function isElapsed(context: Context, node: Node, depth = 0): boolean {
  if (node.type === "BinaryExpression" && node.operator === "-") {
    return NOW.test(context.sourceCode.getText(node));
  }

  if (node.type === "CallExpression") {
    return node.arguments.some((argument) => isElapsed(context, argument, depth));
  }

  const init = depth === 0 ? initOf(context, node) : null;

  return init !== null && isElapsed(context, init, 1);
}

function smallerSide({ left, operator, right }: ESTree.BinaryExpression): Node | null {
  if (operator === "<" || operator === "<=") return left;

  return operator === ">" || operator === ">=" ? right : null;
}

function isAsserted(node: Node): boolean {
  return ancestorsOf(node).some((each) => {
    if (each.type !== "CallExpression") return false;

    const receiver = receiverOf(each);

    return (
      ASSERTS.test(calledName(each) ?? "") ||
      (receiver?.type === "Identifier" && ASSERTS.test(receiver.name))
    );
  });
}

export const testClockRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Refuse a test that takes its result from the clock of the machine: an id from the time, a time read while the file loads, and an upper limit on elapsed time.",
    },
    messages: {
      id: "Two tests that start in the same millisecond get the same value. Use crypto.randomUUID() or a counter.",
      loaded:
        "This time is read while the file loads, so it is old when a test runs, and a run over midnight UTC sees another day. Read it inside the test, or set the clock with vi.setSystemTime.",
      elapsed:
        "A busy machine makes this fail without a defect. Set the clock (vi.useFakeTimers, atClock) and compare exact times, or limit process.cpuUsage() instead of elapsed time.",
    },
  },
  createOnce(context) {
    return {
      CallExpression(node) {
        if (isNow(node)) {
          const text = isText(node);

          if (text !== null && isWholeValue(text)) context.report({ node, messageId: "id" });

          if (runsAtCollection(node)) context.report({ node, messageId: "loaded" });

          return;
        }

        if (!AT_MOST.has(methodOf(node) ?? "")) return;

        const expected = receiverOf(node);

        if (expected?.type === "CallExpression" && isElapsed(context, expected)) {
          context.report({ node, messageId: "elapsed" });
        }
      },
      BinaryExpression(node) {
        const smaller = smallerSide(node);

        if (smaller !== null && isElapsed(context, smaller) && isAsserted(node)) {
          context.report({ node, messageId: "elapsed" });
        }
      },
    };
  },
});
