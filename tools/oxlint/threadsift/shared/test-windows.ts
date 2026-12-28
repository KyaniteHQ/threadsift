import type { Context, ESTree } from "@oxlint/plugins";

import {
  ancestorsOf,
  calledName,
  methodOf,
  outerFunction,
  receiverOf,
  unwrapped,
  valuesOf,
} from "./test-syntax.ts";

type Node = ESTree.Node;

const NOW = /\b(?:Date|performance)\.now\(\)|\bnew Date\(\)/u;

const STARTS_NOW = /^(?:\(\s*)?(?:Date\.now\(\)|new Date\(\))/u;

const SETS_CLOCK =
  /useFakeTimers|setSystemTime|advanceTimers|atClock|SteppedClock|\bDate\.now\s*=|spyOn\(Date,|\bclock\.(?:install|setFixedTime|setSystemTime)\b/u;

const ASSERTS = /^(?:assert|expect)$/u;

const EQUALS = new Set(["equal", "strictEqual", "deepEqual", "deepStrictEqual"]);

const MATCHES = new Set(["toBe", "toEqual", "toStrictEqual", "toBeCloseTo"]);

const ABOVE = new Set(["toBeGreaterThan", "toBeGreaterThanOrEqual"]);

const BELOW = new Set(["toBeLessThan", "toBeLessThanOrEqual"]);

const ROUNDS = /\bMath\.(?:round|floor|trunc|ceil)\b|\/\s*(?:\d|[A-Z_])/u;

const WORDS = /(?<![.\w$])[A-Za-z_$][\w$]*/gu;

interface Order {
  readonly low: Node;
  readonly high: Node;
}

function scopedInit(context: Context, at: Node, name: string): Node | null {
  let scope: ReturnType<Context["sourceCode"]["getScope"]> | null = context.sourceCode.getScope(at);

  while (scope !== null) {
    const variable = scope.set.get(name);

    if (variable !== undefined) {
      const declared = variable.defs[0]?.node;

      return declared?.type === "VariableDeclarator" ? declared.init : null;
    }

    scope = scope.upper;
  }

  return null;
}

function originText(context: Context, node: Node): string {
  const own = context.sourceCode.getText(node);

  return [...own.matchAll(WORDS)].reduce((text, [name]) => {
    const init = scopedInit(context, node, name);

    return init === null ? text : `${text} ${context.sourceCode.getText(init)}`;
  }, own);
}

function readsNow(context: Context, node: Node): boolean {
  return NOW.test(originText(context, node));
}

function held(context: Context, node: Node): Node {
  const bare = unwrapped(node);

  if (bare.type !== "Identifier") return bare;

  const [value] = valuesOf(context, bare);

  return value === undefined ? bare : unwrapped(value);
}

function differenceOf(context: Context, node: Node): ESTree.BinaryExpression | null {
  const value = held(context, node);

  if (value.type === "BinaryExpression") {
    if (value.operator === "-") return value;

    return differenceOf(context, value.left) ?? differenceOf(context, value.right);
  }

  if (value.type !== "CallExpression") return null;

  const receiver = receiverOf(value);

  if (receiver?.type === "Identifier" && receiver.name === "Math") {
    const [first] = value.arguments;

    return first === undefined || first.type === "SpreadElement"
      ? null
      : differenceOf(context, first);
  }

  return null;
}

function isWindow(context: Context, { low, high }: Order): boolean {
  const reads = (node: Node): boolean => readsNow(context, node);
  const readsHere = (node: Node): boolean => NOW.test(context.sourceCode.getText(node));
  const below = differenceOf(context, low);
  const above = differenceOf(context, high);

  const isMeasured =
    below !== null && unwrapped(low).type === "Identifier" && below.right.type !== "Literal";
  const moved = isMeasured ? held(context, low) : unwrapped(low);
  const sinceLater =
    moved.type === "BinaryExpression" &&
    /^[+-]$/u.test(moved.operator) &&
    readsHere(moved.left) &&
    !reads(moved.right);
  const spent = below !== null && !reads(below.left) && reads(below.right) && !reads(high);
  const remaining = above !== null && !reads(above.left) && readsHere(above.right);

  return sinceLater || spent || remaining;
}

function isRoundedElapsed(context: Context, node: Node): boolean {
  const difference = differenceOf(context, node);

  return (
    difference !== null &&
    ROUNDS.test(context.sourceCode.getText(held(context, node))) &&
    readsNow(context, difference.left) !== readsNow(context, difference.right)
  );
}

function isAssertion(node: Node): boolean {
  if (node.type !== "CallExpression") return false;

  const receiver = receiverOf(node);

  return (
    ASSERTS.test(calledName(node) ?? "") ||
    (receiver?.type === "Identifier" && receiver.name === "assert")
  );
}

function isAsserted(node: Node): boolean {
  return isAssertion(node) || ancestorsOf(node).some((each) => isAssertion(each));
}

function setsClock(context: Context, node: Node): boolean {
  const around = outerFunction(node) ?? node;

  return SETS_CLOCK.test(context.sourceCode.getText(around));
}

function expectedOf(node: ESTree.CallExpression): Node | null {
  let receiver = receiverOf(node);

  while (receiver?.type === "MemberExpression") receiver = receiver.object;

  if (receiver?.type !== "CallExpression" || calledName(receiver) !== "expect") return null;

  const [subject] = receiver.arguments;

  return subject === undefined || subject.type === "SpreadElement" ? null : subject;
}

function sidesOf(node: ESTree.CallExpression): ReadonlyArray<Node> {
  const name = methodOf(node) ?? "";
  const receiver = receiverOf(node);
  const given = node.arguments.filter((each) => each.type !== "SpreadElement");

  if (EQUALS.has(name) && receiver?.type === "Identifier" && receiver.name === "assert") {
    return given.slice(0, 2);
  }

  const subject = expectedOf(node);

  return subject === null || !MATCHES.has(name) ? [] : [subject, ...given.slice(0, 1)];
}

function orderOf(node: ESTree.CallExpression): Order | null {
  const name = methodOf(node) ?? "";
  const subject = expectedOf(node);
  const [bound] = node.arguments;

  if (subject === null || bound === undefined || bound.type === "SpreadElement") return null;

  if (ABOVE.has(name)) return { low: bound, high: subject };

  return BELOW.has(name) ? { low: subject, high: bound } : null;
}

export function isClockWindowCall(context: Context, node: ESTree.CallExpression): boolean {
  if (setsClock(context, node)) return false;

  const receiver = receiverOf(node);

  if (receiver?.type === "Identifier" && receiver.name === "Math" && methodOf(node) === "abs") {
    const [given] = node.arguments;

    return given !== undefined && readsNow(context, given) && isAsserted(node);
  }

  const sides = sidesOf(node);

  if (
    sides.some(
      (side) =>
        STARTS_NOW.test(context.sourceCode.getText(side)) ||
        (isRoundedElapsed(context, side) &&
          sides.some((other) => other !== side && unwrapped(other).type === "Literal")),
    )
  ) {
    return true;
  }

  const order = orderOf(node);

  return order !== null && isWindow(context, order);
}

export function isClockWindow(context: Context, node: ESTree.BinaryExpression): boolean {
  const { left, operator, right } = node;

  if (!/^[<>]=?$/u.test(operator) || !isAsserted(node) || setsClock(context, node)) return false;

  return isWindow(
    context,
    operator.startsWith("<") ? { low: left, high: right } : { low: right, high: left },
  );
}
