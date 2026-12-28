import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree } from "@oxlint/plugins";

import {
  ancestorsOf,
  calledName,
  functionAround,
  initOf,
  isFunction,
  methodOf,
  nameOf,
  namedBy,
  readsOf,
  receiverOf,
  valuesOf,
} from "../shared/test-syntax.ts";
import { isClockWindow, isClockWindowCall } from "../shared/test-windows.ts";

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

const TO_TEXT = new Set(["toString", "toFixed", "padStart", "replace", "replaceAll"]);

const SAME_NUMBER = new Set(["Number", "getTime", "valueOf", "floor", "round", "trunc"]);

const IDENTITY = /(?:^id|Id|ID|[sS]lug|[tT]ag)$/u;

const MAX_FLOWS = 3;

function hasSpace(node: Node): boolean {
  if (node.type === "TemplateLiteral") {
    return node.quasis.some(({ value }) => /\s/u.test(value.raw));
  }

  return node.type === "Literal" && typeof node.value === "string" && /\s/u.test(node.value);
}

function isTextual(node: Node): boolean {
  return (
    node.type === "TemplateLiteral" ||
    (node.type === "Literal" && typeof node.value === "string") ||
    (node.type === "BinaryExpression" &&
      node.operator === "+" &&
      (isTextual(node.left) || isTextual(node.right)))
  );
}

function namesIdentity(node: Node | null): boolean {
  return IDENTITY.test(nameOf(node) ?? "");
}

function isIdentityIn(context: Context, node: Node, isText: boolean, depth = 0): boolean {
  const { parent } = node;

  if (parent === null) return false;

  const goOn = (next: Node, text = isText) => isIdentityIn(context, next, text, depth);

  if (parent.type === "TemplateLiteral") return !hasSpace(parent);

  if (parent.type === "BinaryExpression") {
    const other = parent.left === node ? parent.right : parent.left;

    if (parent.operator === "/" && other.type === "Literal") return goOn(parent);

    return parent.operator === "+" && (isText || isTextual(other)) && !hasSpace(other)
      ? isTextual(other) || goOn(parent, true)
      : false;
  }

  if (parent.type === "CallExpression" && parent.callee !== node) {
    const name = calledName(parent) ?? "";

    if (name === "String") return goOn(parent, true);

    return SAME_NUMBER.has(name) && goOn(parent);
  }

  if (parent.type === "MemberExpression" && parent.object === node) {
    const name = methodOf(parent.parent) ?? "";

    if (TO_TEXT.has(name)) return goOn(parent.parent, true);

    if (name === "toISOString") return goOn(parent.parent);

    return SAME_NUMBER.has(name) && goOn(parent.parent);
  }

  if (parent.type === "Property") return parent.value === node && namesIdentity(parent.key);

  const around = parent.type === "ReturnStatement" ? functionAround(node) : parent;

  if (around !== null && isFunction(around)) {
    return isText || namesIdentity(namedBy(around));
  }

  if (parent.type !== "VariableDeclarator") return false;

  return (
    isText ||
    namesIdentity(parent.id) ||
    (depth < MAX_FLOWS &&
      readsOf(context, parent.id).some((read) => isIdentityIn(context, read, isText, depth + 1)))
  );
}

function isToday(node: ESTree.NewExpression): boolean {
  return (
    node.arguments.length === 0 && node.callee.type === "Identifier" && node.callee.name === "Date"
  );
}

function isElapsed(context: Context, node: Node, depth = 0): boolean {
  if (node.type === "BinaryExpression" && node.operator === "-") {
    if (node.left.type === "BinaryExpression" && isElapsed(context, node.left, depth)) return true;

    return readsClock(context, node.left) && readsClock(context, node.right);
  }

  if (node.type === "CallExpression") {
    return node.arguments.some((argument) => isElapsed(context, argument, depth));
  }

  const init = depth === 0 ? initOf(context, node) : null;

  return init !== null && isElapsed(context, init, 1);
}

function readsClock(context: Context, node: Node): boolean {
  if (NOW.test(context.sourceCode.getText(node))) return true;

  return valuesOf(context, node).some((value) => NOW.test(context.sourceCode.getText(value)));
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
        "Refuse a test that takes its result from the clock of the machine: an id from the time, a time read while the file loads, an upper limit on elapsed time, and a window around a time that is read after the fact.",
    },
    messages: {
      id: "Two tests that start in the same millisecond get the same value. Use crypto.randomUUID() or a counter.",
      loaded:
        "This time is read while the file loads, so it is old when a test runs, and a run over midnight UTC sees another day. Read it inside the test, or set the clock with vi.setSystemTime.",
      elapsed:
        "A busy machine makes this fail without a defect. Set the clock (vi.useFakeTimers, atClock) and compare exact times, or limit process.cpuUsage() instead of elapsed time.",
      window:
        "This compares a stored or computed time with a clock that is read later, so the room it leaves is only as wide as the machine is fast. Set the clock and compare the exact time, or read the clock before and after the step and assert that the value lies between them.",
    },
  },
  createOnce(context) {
    return {
      NewExpression(node) {
        if (!isToday(node)) return;

        if (isIdentityIn(context, node, false)) context.report({ node, messageId: "id" });

        if (runsAtCollection(node)) context.report({ node, messageId: "loaded" });
      },
      CallExpression(node) {
        if (isClockWindowCall(context, node)) context.report({ node, messageId: "window" });

        if (isNow(node)) {
          if (isIdentityIn(context, node, false)) context.report({ node, messageId: "id" });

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
        } else if (isClockWindow(context, node)) {
          context.report({ node, messageId: "window" });
        }
      },
    };
  },
});
