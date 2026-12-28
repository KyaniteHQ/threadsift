import type { Context, ESTree } from "@oxlint/plugins";

import { definitionOf, importedFrom, isTrusted, resolved } from "./bindings.ts";
import type { Trusted } from "./bindings.ts";
import { importedDoesFileWork } from "./imported-work.ts";
import { calledMethod, childrenOf, FUNCTIONS, propertyOf } from "./tree.ts";

type Node = ESTree.Node;
type Call = ESTree.CallExpression;

export interface Calls {
  readonly context: Context;
  readonly trusted: Trusted;
  readonly helpers: boolean;
}

const SYNC_MODULES: ReadonlySet<string> = new Set(["node:child_process", "node:fs"]);
const PROMISE_MODULES: ReadonlySet<string> = new Set(["node:fs/promises"]);

const IN_MEMORY: ReadonlySet<string> = new Set([
  "abort",
  "add",
  "clear",
  "delete",
  "error",
  "off",
  "push",
  "removeEventListener",
  "set",
  "warn",
]);

const PER_ITEM: ReadonlySet<string> = new Set(["every", "flatMap", "forEach", "map", "some"]);

const HARMLESS: ReadonlySet<string> = new Set([
  "Boolean",
  "Number",
  "String",
  "clearImmediate",
  "clearInterval",
  "clearTimeout",
  "queueMicrotask",
  "reportError",
  "setImmediate",
  "setInterval",
  "setTimeout",
]);

const PRINTS = /^(?:console\.\w+|process\.std(?:err|out)\.write)$/u;

function isFileCall(context: Context, callee: Node): boolean {
  const target = resolved(context, callee);

  if (importedFrom(context, target, SYNC_MODULES)?.endsWith("Sync") === true) return true;

  return (
    target.type === "MemberExpression" &&
    propertyOf(target) === "kill" &&
    target.object.type === "Identifier" &&
    target.object.name === "process"
  );
}

export function unguarded(node: Node, matches: (inner: Node) => boolean): boolean {
  if (matches(node)) return true;
  if (FUNCTIONS.has(node.type)) return false;

  const skipped = node.type === "TryStatement" && node.handler !== null ? node.block : null;

  return childrenOf(node).some((child) => child !== skipped && unguarded(child, matches));
}

function functionIn(
  context: Context,
  node: Node | undefined,
): ESTree.Function | ESTree.ArrowFunctionExpression | null {
  const found = node === undefined ? null : resolved(context, node);

  return found?.type === "ArrowFunctionExpression" ||
    found?.type === "FunctionExpression" ||
    found?.type === "FunctionDeclaration"
    ? found
    : null;
}

function runsPerItem(call: Call): boolean {
  return PER_ITEM.has(calledMethod(call) ?? "");
}

export function doesFileWork(context: Context, call: Call, seen = new Set<Node>()): boolean {
  if (isFileCall(context, call.callee)) return true;
  if (importedDoesFileWork(context, resolved(context, call.callee))) return true;

  const inside = (node: Node | undefined): boolean => {
    const helper = functionIn(context, node);

    if (helper === null || helper.body === null || seen.has(helper)) return false;

    seen.add(helper);

    return unguarded(
      helper.body,
      (inner) => inner.type === "CallExpression" && doesFileWork(context, inner, seen),
    );
  };

  if (runsPerItem(call)) return call.arguments.some((each) => inside(each));

  return call.callee.type === "Identifier" && inside(call.callee);
}

function helperFails(calls: Calls, node: Node | undefined, seen: Set<Node>): boolean | null {
  const helper = functionIn(calls.context, node);

  if (helper === null || helper.body === null) return null;
  if (helper.async || seen.has(helper)) return false;

  seen.add(helper);

  if (helper.body.type !== "BlockStatement") {
    const only = helper.body.type === "ChainExpression" ? helper.body.expression : helper.body;

    return only.type === "CallExpression" && mayFail(calls, only, seen);
  }

  return unguarded(helper.body, (inner) => {
    if (inner.type === "ThrowStatement") return true;
    if (inner.type === "CallExpression") return isFileCall(calls.context, inner.callee);

    return inner.type === "ExpressionStatement" && statementFails(calls, inner.expression, seen);
  });
}

export function statementFails(calls: Calls, expression: Node, seen = new Set<Node>()): boolean {
  if (expression.type === "UnaryExpression") {
    return statementFails(calls, expression.argument, seen);
  }
  if (expression.type === "ChainExpression") {
    return statementFails(calls, expression.expression, seen);
  }

  return expression.type === "CallExpression" && mayFail(calls, expression, seen);
}

function mayFail(calls: Calls, call: Call, seen: Set<Node>): boolean {
  const { context, trusted, helpers } = calls;
  const { callee } = call;

  if (isFileCall(context, callee)) return true;

  if (
    helpers &&
    runsPerItem(call) &&
    call.arguments.some((each) => helperFails(calls, each, seen) === true)
  ) {
    return true;
  }

  const target = resolved(context, callee);

  if (target.type === "MemberExpression") {
    const method = propertyOf(target);

    if (helpers && PRINTS.test(context.sourceCode.getText(target))) return false;
    if (helpers && runsPerItem(call)) return false;

    return method !== null && !IN_MEMORY.has(method);
  }

  if (!helpers || callee.type !== "Identifier" || isTrusted(context, trusted, callee)) return false;
  if (definitionOf(context, callee) === null) return !HARMLESS.has(callee.name);

  return helperFails(calls, callee, seen) ?? true;
}

export function rejectsWhenCalled(calls: Calls, node: Node | undefined): boolean {
  const { context, trusted } = calls;
  const handler = functionIn(context, node);

  if (handler === null || handler.body === null) return false;

  return unguarded(handler.body, (inner) => {
    if (inner.type === "AwaitExpression") {
      const awaited = inner.argument;

      return !(
        awaited.type === "CallExpression" &&
        awaited.callee.type === "Identifier" &&
        isTrusted(context, trusted, awaited.callee)
      );
    }

    return (
      inner.type === "CallExpression" &&
      (doesFileWork(context, inner) ||
        importedFrom(context, inner.callee, PROMISE_MODULES) !== null)
    );
  });
}
