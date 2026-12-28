import type { Context, ESTree } from "@oxlint/plugins";

import { nodeReaches } from "./called-source.ts";
import {
  ancestorsOf,
  calledName,
  functionAround,
  importedName,
  isFunction,
  isWithin,
  methodOf,
  nameOf,
  namedBy,
  readsOf,
  receiverOf,
  throughWrappers,
  unwrapped,
  variableOf,
} from "./test-syntax.ts";

type Node = ESTree.Node;

const SLEEP_NAMES = /^(?:delay|sleep|pause|wait|setTimeout|waitForTimeout)$/u;

const STEP_NAMES =
  /^(?:setImmediate|step|advanceTimers\w*|runAllTimers\w*|runOnlyPendingTimers\w*)$/u;

const BOUNDED = /Promise\.race\(|AbortSignal|\bsignal\b/u;

const DRAINS = /\.(?:read|next)\(\)/u;

const EXITS = /\b(?:break|return)\b/u;

const DEADLINE =
  /\b(?:Date|performance)\.now\(\)(?:\s*-\s*[\w.]+)?\s*[<>]|[<>]=?\s*(?:Date|performance)\.now\(\)/u;

const CLOCK = /\b(?:Date|performance)\.now\(\)/u;

const LOOPS = new Set([
  "ForStatement",
  "ForOfStatement",
  "ForInStatement",
  "WhileStatement",
  "DoWhileStatement",
]);

const SETTLES = new Set(["rejects", "doesNotReject"]);

const AT_ONCE = new Set(["all", "allSettled"]);

export type Loop = ESTree.ForStatement | ESTree.WhileStatement | ESTree.DoWhileStatement;

function isTimer(context: Context, callee: Node): boolean {
  const { sourceCode } = context;

  return (
    ["setTimeout", "scheduler"].includes(importedName(context, callee) ?? "") ||
    /^(?:timers\.setTimeout|scheduler\.wait)$/u.test(sourceCode.getText(callee))
  );
}

function resolvesOnTimer(context: Context, node: Node): boolean {
  if (node.type !== "NewExpression" || nameOf(node.callee) !== "Promise") return false;

  const [executor] = node.arguments;

  if (executor === undefined || !isFunction(executor)) return false;

  const [resolve] = executor.params;
  const name = resolve?.type === "Identifier" ? resolve.name : null;
  const text = context.sourceCode.getText(executor);

  return (
    name !== null &&
    new RegExp(
      String.raw`setTimeout\(\s*(?:${name}\b|(?:\([^)]*\)|\w+)\s*=>[\s\S]*?\b${name}\()`,
      "u",
    ).test(text)
  );
}

function sleepsOnly(context: Context, helper: Node, seen: Set<Node>): boolean {
  if (!isFunction(helper) || helper.body === null) return false;

  const { body } = helper;

  if (body.type !== "BlockStatement") return isSleep(context, body, seen);

  return (
    body.body.length > 0 &&
    body.body.every((statement) => {
      const inner =
        statement.type === "ExpressionStatement"
          ? statement.expression
          : statement.type === "ReturnStatement"
            ? statement.argument
            : null;

      return inner !== null && isSleep(context, inner, seen);
    })
  );
}

function localHelper(context: Context, callee: Node): Node | null {
  const definition = variableOf(context, callee)?.defs[0];

  if (definition?.type === "FunctionName") return definition.node;

  return definition?.node.type === "VariableDeclarator" ? definition.node.init : null;
}

function isGivenUp(context: Context, call: ESTree.CallExpression, seen: Set<Node>): boolean {
  const { callee, parent } = call;
  const [list] = call.arguments;

  return (
    context.sourceCode.getText(callee) === "Promise.race" &&
    throughWrappers(call).parent?.type === "ExpressionStatement" &&
    parent !== null &&
    list?.type === "ArrayExpression" &&
    list.elements.some(
      (each) => each !== null && methodOf(each) !== "then" && isSleep(context, each, seen),
    )
  );
}

export function isSleep(context: Context, wrapped: Node, seen = new Set<Node>()): boolean {
  const node = unwrapped(wrapped);

  if (node.type !== "CallExpression") return resolvesOnTimer(context, node);

  if (methodOf(node) === "then") {
    const receiver = receiverOf(node);

    return receiver !== null && isSleep(context, receiver, seen);
  }

  if (methodOf(node) === "waitForTimeout" || isTimer(context, node.callee)) return true;

  if (methodOf(node) === "evaluate") {
    const [inPage] = node.arguments;

    return inPage !== undefined && isFunction(inPage) && sleepsOnly(context, inPage, seen);
  }

  if (isGivenUp(context, node, seen)) return true;

  if (node.callee.type !== "Identifier") return false;

  const [first] = node.arguments;

  if (
    SLEEP_NAMES.test(node.callee.name) &&
    node.callee.name !== "setTimeout" &&
    first !== undefined &&
    !isFunction(first) &&
    first.type !== "ObjectExpression"
  ) {
    return true;
  }

  const helper = localHelper(context, node.callee);

  if (helper === null || seen.has(helper)) return false;

  seen.add(helper);

  const isOnly = sleepsOnly(context, helper, seen);

  seen.delete(helper);

  return isOnly;
}

function isStep(context: Context, awaited: ESTree.AwaitExpression): boolean {
  const { argument } = awaited;

  return (
    argument.type === "CallExpression" &&
    (STEP_NAMES.test(calledName(argument) ?? "") ||
      STEP_NAMES.test(importedName(context, argument.callee) ?? ""))
  );
}

function canHang(context: Context, awaited: ESTree.AwaitExpression): boolean {
  const { argument } = awaited;

  return (
    !isSleep(context, argument) &&
    !isStep(context, awaited) &&
    !nodeReaches(context, argument, BOUNDED)
  );
}

function drains(
  context: Context,
  awaited: ESTree.AwaitExpression,
  isPaused: boolean,
  isClocked: boolean,
): boolean {
  return !isPaused && !isClocked && DRAINS.test(context.sourceCode.getText(awaited.argument));
}

export function hungPollReads(
  context: Context,
  loop: Loop,
  awaits: ReadonlyArray<ESTree.AwaitExpression>,
): ReadonlyArray<Node> {
  const inside = awaits.filter(
    (each) => isWithin(each, loop) && functionAround(each) === functionAround(loop),
  );
  const { sourceCode } = context;
  const test = loop.test ?? null;
  const isEndless = test === null || (test.type === "Literal" && test.value === true);
  const isPaused = inside.some((each) => isSleep(context, each.argument));
  const isClocked =
    (test !== null && CLOCK.test(sourceCode.getText(test))) ||
    CLOCK.test(sourceCode.getText(loop.body));
  const reads = inside.filter(
    (each) => canHang(context, each) && !drains(context, each, isPaused, isClocked),
  );

  const isCounted =
    loop.type === "ForStatement" &&
    loop.update !== null &&
    /(?:\+\+|--|[+-]=\s*1)$/u.test(sourceCode.getText(loop.update));

  const isPoll =
    (isPaused && (!isCounted || EXITS.test(sourceCode.getText(loop.body)))) ||
    (test !== null &&
      (CLOCK.test(sourceCode.getText(test)) || reads.some((each) => isWithin(each, test)))) ||
    DEADLINE.test(sourceCode.getText(loop.body)) ||
    (isEndless && isClocked);

  return isPoll ? reads : [];
}

export function hungStreamReads(
  context: Context,
  loop: ESTree.ForOfStatement,
): ReadonlyArray<Node> {
  const isHung =
    loop.await &&
    DEADLINE.test(context.sourceCode.getText(loop.body)) &&
    !nodeReaches(context, loop.right, BOUNDED);

  return isHung ? [loop.right] : [];
}

export function hungRecursionReads(
  context: Context,
  call: ESTree.CallExpression,
  awaits: ReadonlyArray<ESTree.AwaitExpression>,
): ReadonlyArray<Node> {
  const around = functionAround(call);
  const name = around === null ? null : namedBy(around);

  if (name === null || variableOf(context, call.callee) !== variableOf(context, name)) return [];

  const inside = awaits.filter((each) => functionAround(each) === around);

  if (!inside.some((each) => isSleep(context, each.argument))) return [];

  return inside.filter((each) => unwrapped(each) !== call && canHang(context, each));
}

function isRecursive(context: Context, around: Node): boolean {
  const name = namedBy(around);

  return name !== null && readsOf(context, name).some((read) => isWithin(read, around));
}

function isPolled(context: Context, node: Node, started: Node): boolean {
  const around = functionAround(node);
  const isRepeated = ancestorsOf(node).some(
    (each) =>
      LOOPS.has(each.type) &&
      (around === null || isWithin(each, around)) &&
      !isWithin(started, each),
  );

  return isRepeated || (around !== null && isRecursive(context, around));
}

function isWaitedFor(identifier: Node): boolean {
  const { parent } = identifier;

  if (parent === null) return false;

  if (parent.type === "AwaitExpression" || parent.type === "ReturnStatement") return true;

  if (parent.type === "ArrayExpression") {
    const call = parent.parent;

    return call?.type === "CallExpression" && AT_ONCE.has(methodOf(call) ?? "");
  }

  if (parent.type === "Property") return parent.parent.parent?.type === "ReturnStatement";

  if (parent.type === "MemberExpression") return nameOf(parent) === "then";

  if (parent.type !== "CallExpression") return false;

  const chain = parent.parent?.type === "MemberExpression" ? nameOf(parent.parent) : null;

  return SETTLES.has(methodOf(parent) ?? "") || chain === "resolves" || chain === "rejects";
}

export function isOrderingSleep(
  context: Context,
  awaited: ESTree.AwaitExpression,
  declarators: ReadonlyArray<ESTree.VariableDeclarator>,
): boolean {
  if (!isSleep(context, awaited.argument)) return false;

  const around = functionAround(awaited);

  return declarators.some((declarator) => {
    const { id, init } = declarator;

    return (
      init?.type === "CallExpression" &&
      id.type === "Identifier" &&
      declarator.range[1] <= awaited.range[0] &&
      functionAround(declarator) === around &&
      !isSleep(context, init) &&
      !isPolled(context, awaited, declarator) &&
      readsOf(context, id).some((read) => read.range[0] >= awaited.range[1] && isWaitedFor(read))
    );
  });
}
