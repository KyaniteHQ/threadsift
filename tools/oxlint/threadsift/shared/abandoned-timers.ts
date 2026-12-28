import type { Context, ESTree } from "@oxlint/plugins";

import { definitionOf, functionOf, importedFrom, resolved } from "./bindings.ts";
import { variableOf } from "./test-syntax.ts";
import {
  calledMethod,
  calledName,
  childrenOf,
  enclosing,
  FUNCTIONS,
  propertyOf,
  someWithin,
} from "./tree.ts";

type Node = ESTree.Node;

const PROMISE_TIMERS: ReadonlySet<string> = new Set(["node:timers/promises", "timers/promises"]);

const CALLBACK_TIMERS: ReadonlySet<string> = new Set(["node:timers", "timers"]);

const OPTIONS_AT: ReadonlyMap<string, number> = new Map([
  ["setTimeout", 2],
  ["wait", 1],
]);

const PAUSES = /^(?:delay|sleep|pause|wait)$/u;

const STOPPERS = /signal|abort/iu;

const CHAINS: ReadonlySet<string | null> = new Set(["then", "catch", "finally"]);

const CLEARS: ReadonlySet<string | null> = new Set(["clearTimeout", "clearInterval"]);

export function raced(call: ESTree.CallExpression): ReadonlyArray<Node> {
  const { callee } = call;
  const [list] = call.arguments;
  const isRace =
    callee.type === "MemberExpression" &&
    callee.object.type === "Identifier" &&
    callee.object.name === "Promise" &&
    (propertyOf(callee) === "race" || propertyOf(callee) === "any");

  return isRace && list !== undefined ? [list] : [];
}

function elementsOf(context: Context, list: Node): ReadonlyArray<Node> {
  const given = resolved(context, list);

  if (given.type !== "ArrayExpression") return [];

  return given.elements.flatMap((each) => {
    if (each === null) return [];

    return each.type === "SpreadElement" ? elementsOf(context, each.argument) : [each];
  });
}

function isTimerCall(context: Context, call: ESTree.CallExpression): boolean {
  const { callee } = call;

  if (importedFrom(context, callee, CALLBACK_TIMERS) === "setTimeout") return true;

  if (callee.type === "MemberExpression") {
    return (
      propertyOf(callee) === "setTimeout" &&
      callee.object.type === "Identifier" &&
      (callee.object.name === "window" || callee.object.name === "globalThis")
    );
  }

  return (
    callee.type === "Identifier" &&
    callee.name === "setTimeout" &&
    definitionOf(context, callee) === null
  );
}

function canBeStopped(context: Context, options: Node | undefined): boolean {
  if (options === undefined) return false;

  const given = resolved(context, options);

  if (given.type !== "ObjectExpression") return true;

  return given.properties.some(
    (property) =>
      property.type === "SpreadElement" ||
      (property.key.type === "Identifier" &&
        (property.key.name === "signal" ||
          (property.key.name === "ref" &&
            property.value.type === "Literal" &&
            property.value.value === false))),
  );
}

function namesStopper(node: Node): boolean {
  return someWithin(node, (inner) => inner.type === "Identifier" && STOPPERS.test(inner.name));
}

function handleOf(context: Context, call: ESTree.CallExpression): string | null {
  const { parent } = call;

  if (parent.type === "VariableDeclarator") return context.sourceCode.getText(parent.id);

  return parent.type === "AssignmentExpression" ? context.sourceCode.getText(parent.left) : null;
}

function isDropped({ parent }: ESTree.CallExpression): boolean {
  return (
    parent.type === "ExpressionStatement" ||
    (parent.type === "ArrowFunctionExpression" && parent.body.type !== "BlockStatement")
  );
}

function isDisposed({ parent }: ESTree.CallExpression): boolean {
  return (
    (parent.type === "VariableDeclarator" &&
      parent.parent.type === "VariableDeclaration" &&
      (parent.parent.kind === "using" || parent.parent.kind === "await using")) ||
    (parent.type === "MemberExpression" && propertyOf(parent) === "unref")
  );
}

function isOnFailureOnly(node: Node): boolean {
  const { parent } = node;

  if (parent === null) return false;

  if (parent.type === "CatchClause") return true;

  const caught =
    parent.type === "CallExpression" &&
    calledMethod(parent) === "catch" &&
    parent.arguments.some((each) => each === node);

  return caught || isOnFailureOnly(parent);
}

function isCleared(context: Context, call: ESTree.CallExpression): boolean {
  const handle = handleOf(context, call);

  if (isDisposed(call)) return true;

  if (handle === null) return !isDropped(call);

  return someWithin(context.sourceCode.ast, (inner) => {
    if (inner.type !== "CallExpression") return false;

    if (
      inner.callee.type === "MemberExpression" &&
      propertyOf(inner.callee) === "unref" &&
      context.sourceCode.getText(inner.callee.object) === handle
    ) {
      return true;
    }

    if (!CLEARS.has(calledName(inner))) return false;

    const [cleared] = inner.arguments;

    return (
      cleared !== undefined &&
      context.sourceCode.getText(cleared) === handle &&
      !isOnFailureOnly(inner)
    );
  });
}

function ownNodes(node: Node): ReadonlyArray<Node> {
  return childrenOf(node).flatMap((child) =>
    FUNCTIONS.has(child.type) ? [] : [child].concat(ownNodes(child)),
  );
}

function returnedBy(helper: Node): ReadonlyArray<Node> {
  if (!("body" in helper) || helper.body === null || Array.isArray(helper.body)) return [];

  const { body } = helper;

  if (body.type !== "BlockStatement") return [body];

  const nodes = ownNodes(body);
  const returned = nodes.flatMap((each) =>
    each.type === "ReturnStatement" && each.argument !== null ? [each.argument] : [],
  );
  const onlyPauses = body.body.every(
    (statement) =>
      statement.type === "ThrowStatement" ||
      (statement.type === "ReturnStatement" && statement.argument?.type !== "CallExpression") ||
      (statement.type === "ExpressionStatement" && statement.expression.type === "AwaitExpression"),
  );

  return onlyPauses
    ? [
        ...returned,
        ...nodes.flatMap((each) => (each.type === "AwaitExpression" ? [each.argument] : [])),
      ]
    : returned;
}

interface Executor {
  readonly settles: ReadonlySet<string>;
  readonly timers: ReadonlyArray<ESTree.CallExpression>;
  readonly body: Node;
  readonly declares: Node | null;
}

const SETTLERS: ReadonlyArray<string> = ["resolve", "reject"];

function timersIn(context: Context, body: Node): ReadonlyArray<ESTree.CallExpression> {
  const timers: Array<ESTree.CallExpression> = [];

  someWithin(body, (inner) => {
    if (inner.type === "CallExpression" && isTimerCall(context, inner)) timers.push(inner);

    return false;
  });

  return timers;
}

function promiseExecutor(context: Context, made: ESTree.NewExpression): Executor | null {
  const [given] = made.arguments;

  if (made.callee.type !== "Identifier" || made.callee.name !== "Promise" || given === undefined) {
    return null;
  }

  const executor = resolved(context, given);

  if (!("params" in executor) || !("body" in executor)) return null;

  const settles = new Set(
    executor.params.flatMap((each) => (each.type === "Identifier" ? [each.name] : [])),
  );

  return { settles, timers: timersIn(context, executor), body: executor, declares: null };
}

function settlersIn(pattern: Node): ReadonlyArray<string> {
  if (pattern.type === "Identifier") return SETTLERS.map((each) => `${pattern.name}.${each}`);

  if (pattern.type !== "ObjectPattern") return [];

  return pattern.properties.flatMap((each) =>
    each.type === "Property" &&
    each.key.type === "Identifier" &&
    SETTLERS.includes(each.key.name) &&
    each.value.type === "Identifier"
      ? [each.value.name]
      : [],
  );
}

function withResolvers(context: Context, call: ESTree.CallExpression): Executor | null {
  const { callee, parent } = call;

  if (context.sourceCode.getText(callee) !== "Promise.withResolvers") return null;

  if (parent.type !== "VariableDeclarator") return null;

  const body = enclosing(parent, FUNCTIONS) ?? context.sourceCode.ast;

  return {
    settles: new Set(settlersIn(parent.id)),
    timers: timersIn(context, body),
    body,
    declares: parent.id,
  };
}

function executorOf(context: Context, node: Node): Executor | null {
  if (node.type === "NewExpression") return promiseExecutor(context, node);

  return node.type === "CallExpression" ? withResolvers(context, node) : null;
}

function isSettler(context: Context, node: Node, settles: ReadonlySet<string>): boolean {
  return (
    (node.type === "Identifier" || node.type === "MemberExpression") &&
    settles.has(context.sourceCode.getText(node))
  );
}

function settlesFrom(context: Context, node: Node, settles: ReadonlySet<string>): boolean {
  return [node, resolved(context, node)].some((from) =>
    someWithin(from, (inner) => isSettler(context, inner, settles)),
  );
}

function abandonedIn(context: Context, executor: Executor): Array<ESTree.CallExpression> {
  return executor.timers.filter((timer) => {
    const [callback] = timer.arguments;

    return (
      callback !== undefined &&
      settlesFrom(context, callback, executor.settles) &&
      !isCleared(context, timer)
    );
  });
}

function isWithin(inner: Node, outer: Node): boolean {
  return outer.range[0] <= inner.range[0] && inner.range[1] <= outer.range[1];
}

export function handMadeRace(context: Context, node: Node): ReadonlyArray<ESTree.CallExpression> {
  const executor = executorOf(context, node);

  if (executor === null) return [];

  const abandoned = abandonedIn(context, executor);
  const { declares } = executor;
  const timed: ReadonlyArray<Node> = executor.timers.flatMap((timer) => {
    const [callback] = timer.arguments;

    return callback === undefined ? [] : [timer, resolved(context, callback)];
  });
  const skipped = declares === null ? timed : [...timed, declares];
  const otherwise = someWithin(
    executor.body,
    (inner) =>
      isSettler(context, inner, executor.settles) &&
      inner.parent !== null &&
      inner.parent.type !== "ArrowFunctionExpression" &&
      !FUNCTIONS.has(inner.parent.type) &&
      !skipped.some((each) => isWithin(inner, each)),
  );

  return otherwise ? abandoned : [];
}

export function isAbandonedTimer(context: Context, value: Node, seen = new Set<Node>()): boolean {
  const node = resolved(context, value);

  if (seen.has(node)) return false;

  seen.add(node);

  const executor = executorOf(context, node);

  if (executor !== null) return abandonedIn(context, executor).length > 0;

  if (node.type === "MemberExpression" && propertyOf(node) === "promise") {
    return isAbandonedTimer(context, node.object, seen);
  }

  if (node.type === "Identifier") {
    return (variableOf(context, node)?.references ?? []).some(
      ({ writeExpr }) =>
        writeExpr !== null && writeExpr !== undefined && isAbandonedTimer(context, writeExpr, seen),
    );
  }

  if (node.type !== "CallExpression") return false;

  const lists = raced(node);

  if (lists.length > 0) {
    return lists.some((list) =>
      elementsOf(context, list).some((each) => isAbandonedTimer(context, each, seen)),
    );
  }

  if (CHAINS.has(calledMethod(node)) && node.callee.type === "MemberExpression") {
    return isAbandonedTimer(context, node.callee.object, seen);
  }

  const timer = importedFrom(context, node.callee, PROMISE_TIMERS);
  const optionsAt = timer === null ? undefined : OPTIONS_AT.get(timer);

  if (optionsAt !== undefined) return !canBeStopped(context, node.arguments[optionsAt]);

  const helper = functionOf(context, node.callee);

  if (helper !== null) {
    return returnedBy(helper).some((each) => isAbandonedTimer(context, each, seen));
  }

  return PAUSES.test(calledName(node) ?? "") && !node.arguments.some(namesStopper);
}

export function abandonedRacers(
  context: Context,
  call: ESTree.CallExpression,
): ReadonlyArray<Node> {
  return raced(call).flatMap((list) =>
    elementsOf(context, list).filter((each) => isAbandonedTimer(context, each)),
  );
}
