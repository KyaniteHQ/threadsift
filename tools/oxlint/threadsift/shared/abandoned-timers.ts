import type { Context, ESTree } from "@oxlint/plugins";

import { definitionOf, functionOf, importedFrom, originalName, resolved } from "./bindings.ts";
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

const GLOBALS: ReadonlySet<string> = new Set(["window", "globalThis"]);

const OPTIONS_AT: ReadonlyMap<string, number> = new Map([
  ["setTimeout", 2],
  ["wait", 1],
]);

const SETTLERS: ReadonlySet<string> = new Set(["resolve", "reject"]);

const CHAINS: ReadonlySet<string | null> = new Set(["then", "catch", "finally"]);

const CLEARS: ReadonlySet<string | null> = new Set(["clearTimeout", "clearInterval"]);

export interface SettlingTimer {
  readonly call: ESTree.CallExpression;
  readonly callback: Node;
  readonly promise: Node;
}

interface Raced {
  readonly promises: ReadonlyArray<Node>;
  readonly endless: ReadonlyArray<Node>;
}

function isWithin(inner: Node, outer: Node): boolean {
  return outer.range[0] <= inner.range[0] && inner.range[1] <= outer.range[1];
}

function isAbsent(node: Node): boolean {
  return (
    (node.type === "Identifier" && node.name === "undefined") ||
    (node.type === "UnaryExpression" && node.operator === "void") ||
    (node.type === "Literal" && node.value === null)
  );
}

function isTimerCall(context: Context, { callee }: ESTree.CallExpression): boolean {
  if (importedFrom(context, callee, CALLBACK_TIMERS) === "setTimeout") return true;

  if (callee.type === "MemberExpression") {
    return (
      propertyOf(callee) === "setTimeout" &&
      callee.object.type === "Identifier" &&
      GLOBALS.has(callee.object.name)
    );
  }

  return (
    callee.type === "Identifier" &&
    callee.name === "setTimeout" &&
    definitionOf(context, callee) === null
  );
}

function isWithResolvers(context: Context, node: Node): boolean {
  return (
    node.type === "CallExpression" &&
    context.sourceCode.getText(node.callee) === "Promise.withResolvers"
  );
}

function isExecutor(node: Node): boolean {
  const { parent } = node;

  return (
    parent?.type === "NewExpression" &&
    parent.callee.type === "Identifier" &&
    parent.callee.name === "Promise" &&
    parent.arguments[0] === node
  );
}

function settledPromise(context: Context, node: Node): Node | null {
  const root = node.type === "MemberExpression" ? node.object : node;
  const { parent } = node;
  const isPropertyName =
    parent?.type === "MemberExpression" && parent.property === node && !parent.computed;

  if (root.type !== "Identifier" || isPropertyName) return null;

  const definition = definitionOf(context, root);

  if (definition === null || definition.name === root) return null;

  const { node: declared } = definition;

  if (definition.type === "Parameter") {
    return node.type === "Identifier" && isExecutor(declared) ? declared.parent : null;
  }

  if (declared.type !== "VariableDeclarator" || declared.init === null) return null;

  if (!isWithResolvers(context, declared.init)) return null;

  const settler = node.type === "MemberExpression" ? propertyOf(node) : originalName(context, root);

  return settler !== null && SETTLERS.has(settler) ? declared.init : null;
}

export function settlingTimer(context: Context, call: ESTree.CallExpression): SettlingTimer | null {
  const [given] = call.arguments;

  if (given === undefined || !isTimerCall(context, call)) return null;

  const callback = resolved(context, given);
  let promise: Node | null = null;

  someWithin(callback, (inner) => {
    promise = settledPromise(context, inner);

    return promise !== null;
  });

  return promise === null ? null : { call, callback, promise };
}

function settledElsewhere(context: Context, { call, callback, promise }: SettlingTimer): boolean {
  const made = promise.type === "NewExpression";
  const scope = made ? promise : (enclosing(promise, FUNCTIONS) ?? context.sourceCode.ast);
  const declared = promise.parent?.type === "VariableDeclarator" ? promise.parent.id : null;

  return someWithin(
    scope,
    (inner) =>
      !isWithin(inner, call) &&
      !isWithin(inner, callback) &&
      (declared === null || !isWithin(inner, declared)) &&
      settledPromise(context, inner) === promise,
  );
}

function onFailureOnly(node: Node, timer: Node): boolean {
  const { parent } = node;

  if (parent === null || isWithin(timer, node)) return false;

  const isHandler =
    node.type === "CatchClause" ||
    (parent.type === "CallExpression" &&
      calledMethod(parent) === "catch" &&
      parent.arguments.some((each) => each === node));

  return isHandler || onFailureOnly(parent, timer);
}

function stops(use: Node, timer: Node): boolean {
  const { parent } = use;

  if (parent?.type === "MemberExpression") return propertyOf(parent) === "unref";

  return (
    parent?.type === "CallExpression" &&
    CLEARS.has(calledName(parent)) &&
    parent.arguments[0] === use &&
    !isWithin(parent, timer) &&
    !onFailureOnly(parent, timer)
  );
}

function handleOf({ parent }: ESTree.CallExpression): Node | null {
  if (parent.type === "VariableDeclarator") return parent.id;

  return parent.type === "AssignmentExpression" ? parent.left : null;
}

function isStopped(context: Context, call: ESTree.CallExpression): boolean {
  const { parent } = call;

  if (parent.type === "MemberExpression") return propertyOf(parent) === "unref";

  if (
    parent.type === "VariableDeclarator" &&
    parent.parent.type === "VariableDeclaration" &&
    (parent.parent.kind === "using" || parent.parent.kind === "await using")
  ) {
    return true;
  }

  const handle = handleOf(call);

  if (handle === null) {
    return !(
      parent.type === "ExpressionStatement" ||
      parent.type === "ReturnStatement" ||
      (parent.type === "ArrowFunctionExpression" && parent.body === call)
    );
  }

  if (handle.type === "Identifier") {
    return (variableOf(context, handle)?.references ?? []).some(({ identifier }) =>
      stops(identifier, call),
    );
  }

  const text = context.sourceCode.getText(handle);
  const owner = enclosing(call, new Set(["ClassBody"])) ?? context.sourceCode.ast;

  return someWithin(
    owner,
    (inner) =>
      inner.type === "MemberExpression" &&
      context.sourceCode.getText(inner) === text &&
      stops(inner, call),
  );
}

export function leftPending(
  context: Context,
  timer: SettlingTimer,
  raced: ReadonlySet<Node>,
): boolean {
  return (
    !isStopped(context, timer.call) &&
    (raced.has(timer.promise) || settledElsewhere(context, timer))
  );
}

function canBeStopped(context: Context, options: Node | undefined): boolean {
  if (options === undefined) return false;

  const given = resolved(context, options);

  if (isAbsent(given)) return false;

  if (given.type !== "ObjectExpression") return true;

  return given.properties.some((property) => {
    if (property.type === "SpreadElement") return true;

    if (property.key.type !== "Identifier") return false;

    const value = resolved(context, property.value);

    if (property.key.name === "ref") return value.type === "Literal" && value.value === false;

    return property.key.name === "signal" && !isAbsent(value);
  });
}

function isEndlessWait(context: Context, call: ESTree.CallExpression): boolean {
  const timer = importedFrom(context, call.callee, PROMISE_TIMERS);
  const optionsAt = timer === null ? undefined : OPTIONS_AT.get(timer);

  if (optionsAt !== undefined) return !canBeStopped(context, call.arguments[optionsAt]);

  const [, signal] = call.arguments;

  return (
    call.callee.type === "Identifier" &&
    originalName(context, call.callee) === "pause" &&
    signal !== undefined &&
    isAbsent(resolved(context, signal))
  );
}

function ownNodes(node: Node): ReadonlyArray<Node> {
  return childrenOf(node).flatMap((child) =>
    FUNCTIONS.has(child.type) ? [] : [child].concat(ownNodes(child)),
  );
}

function returnedBy(helper: Node): ReadonlyArray<Node> {
  if (!("body" in helper) || helper.body === null || Array.isArray(helper.body)) return [];

  const { body } = helper;

  return body.type === "BlockStatement"
    ? ownNodes(body).flatMap((each) =>
        each.type === "ReturnStatement" && each.argument !== null ? [each.argument] : [],
      )
    : [body];
}

function sourcesOf(context: Context, value: Node, seen: Set<Node>): ReadonlyArray<Node> {
  const node = resolved(context, value);

  if (seen.has(node)) return [];

  seen.add(node);

  if (node.type === "Identifier") {
    const declared = definitionOf(context, node)?.node;

    return declared?.type === "VariableDeclarator" && declared.init !== null ? [declared.init] : [];
  }

  if (node.type === "MemberExpression" && propertyOf(node) === "promise") {
    return sourcesOf(context, node.object, seen);
  }

  if (node.type !== "CallExpression") return [node];

  if (CHAINS.has(calledMethod(node)) && node.callee.type === "MemberExpression") {
    return sourcesOf(context, node.callee.object, seen);
  }

  const helper = functionOf(context, node.callee);

  return helper === null
    ? [node]
    : returnedBy(helper).flatMap((each) => sourcesOf(context, each, seen));
}

function elementsOf(context: Context, list: Node): ReadonlyArray<Node> {
  const given = resolved(context, list);

  if (given.type !== "ArrayExpression") return [];

  return given.elements.flatMap((each) => {
    if (each === null) return [];

    return each.type === "SpreadElement" ? elementsOf(context, each.argument) : [each];
  });
}

export function racedBy(context: Context, call: ESTree.CallExpression): Raced {
  const { callee } = call;
  const [list] = call.arguments;
  const isRace =
    callee.type === "MemberExpression" &&
    callee.object.type === "Identifier" &&
    callee.object.name === "Promise" &&
    (propertyOf(callee) === "race" || propertyOf(callee) === "any");

  if (!isRace || list === undefined) return { promises: [], endless: [] };

  const racers = elementsOf(context, list).map((element) => ({
    element,
    sources: sourcesOf(context, element, new Set()),
  }));

  return {
    promises: racers.flatMap(({ sources }) => sources),
    endless: racers
      .filter(({ sources }) =>
        sources.some(
          (source) => source.type === "CallExpression" && isEndlessWait(context, source),
        ),
      )
      .map(({ element }) => element),
  };
}
