import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree } from "@oxlint/plugins";

import { nodeReaches } from "../shared/called-source.ts";
import { lateReleases, unheldOpens } from "../shared/test-releases.ts";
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
  receiverOf,
  valuesOf,
  variableOf,
} from "../shared/test-syntax.ts";

type Node = ESTree.Node;

const ENDS = new Set(["close", "stop", "dispose", "disconnect"]);

const LISTENS = new Set(["on", "once", "addListener", "prependListener"]);

const UNLISTENS = new Set(["off", "removeListener", "removeAllListeners"]);

const REMOVES = /\.(?:delete|close|stop|dispose)\(|\b(?:rm|rmdir|unlink)\(/u;

const CLEANS_UP = /^(?:defer|adopt|onTestFinished|afterEach|afterAll|after)$/u;

const SERVERS = new Set(["serve", "createServer", "createSecureServer"]);

const SERVER_NAME = /(?:^|\.)(?:\w*S|s)erver$/u;

const SERVER_TYPE = /:\s*(?:\w+\.)?(?:\w*Server|ServerType)\b/u;

const CLOSE_EVENT = /["']close["']/u;

const HANDED_OVER = /\bimport\(/u;

const CHAINS = new Set(["then", "catch", "finally"]);

const CLOSER_NAME = /^(?:close|stop|dispose|remove|clean|tear|end|asyncDispose)/iu;

const WAITS_FOR_EVENT = /\bwaitFor\w*\(/u;

export const testCleanupRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Refuse a process listener of a test that stays when a step fails, a close that nobody waits for, a cleanup that stops at its first failure, and a cleanup that only runs when every step before it succeeds.",
    },
    messages: {
      listener:
        "This process listener stays for every later test file of the worker. Remove it with process.off in a finally block or in onTestFinished.",
      ignored:
        "Nobody waits for this close, so the next step or test file starts while it still runs, and its failure is lost. Await or return it. For a node:http server, await a promise that its close callback resolves.",
      firstFailure:
        "The first failure ends this cleanup while the other removals still run. Use Promise.allSettled and throw what was rejected afterwards.",
      unheld:
        "A step after this can fail, and then nobody holds what was just opened, so it stays for the rest of the run. Put it on an AsyncDisposableStack and move the stack when every step has succeeded, or register its cleanup at once.",
      atEnd:
        "A step before this can fail, and then this cleanup never runs, so the handle, server or folder stays for the rest of the run and a test can hang on it. Declare it with using or await using, register the cleanup with onTestFinished right after it is opened, or move it into a finally block.",
    },
  },
  createOnce(context) {
    const listens: Array<ESTree.CallExpression> = [];
    const unlistens: Array<ESTree.CallExpression> = [];

    function checkEnd(node: ESTree.BlockStatement): void {
      for (const open of unheldOpens(context, node.body)) {
        context.report({ node: open, messageId: "unheld" });
      }

      const { parent } = node;
      const isBody =
        isFunction(parent) ||
        (parent.type === "TryStatement" && parent.block.range[0] === node.range[0]);

      if (!isBody) return;

      for (const late of lateReleases(context, node.body)) {
        context.report({ node: late, messageId: "atEnd" });
      }
    }

    return {
      before() {
        listens.length = 0;
        unlistens.length = 0;
      },
      BlockStatement: checkEnd,
      CallExpression(node) {
        const name = methodOf(node);
        const receiver = receiverOf(node);

        if (ENDS.has(name ?? "") && isIgnored(context, node)) {
          context.report({ node, messageId: "ignored" });
        }

        if (name === null || receiver?.type !== "Identifier") return;

        if (receiver.name === "process") {
          if (LISTENS.has(name)) listens.push(node);

          if (UNLISTENS.has(name) && runsOnFailure(node)) unlistens.push(node);
        }

        if (name === "all" && receiver.name === "Promise") {
          const removals = context.sourceCode.getText(node);
          const isRemoval = REMOVES.test(removals) && !WAITS_FOR_EVENT.test(removals);

          if (isRemoval || cleansUp(context, node)) {
            context.report({ node, messageId: "firstFailure" });
          }
        }
      },
      "Program:exit"() {
        for (const node of listens) {
          if (!unlistens.some((removal) => removes(context, removal, node))) {
            context.report({ node, messageId: "listener" });
          }
        }
      },
    };
  },
});

function isServer(context: Context, node: Node): boolean {
  const values = valuesOf(context, node);

  if (values.length === 0 && SERVER_NAME.test(context.sourceCode.getText(node))) return true;

  const [declared] = variableOf(context, node)?.identifiers ?? [];

  if (declared !== undefined && SERVER_TYPE.test(context.sourceCode.getText(declared))) return true;

  return values.some(
    (value) =>
      value.type === "CallExpression" &&
      SERVERS.has(importedName(context, value.callee) ?? calledName(value) ?? ""),
  );
}

function isIgnored(context: Context, node: ESTree.CallExpression): boolean {
  const receiver = receiverOf(node);

  if (receiver === null) return false;

  if (methodOf(node) === "close" && node.arguments.length === 0 && isServer(context, receiver)) {
    const around = functionAround(node);

    return around === null || !CLOSE_EVENT.test(context.sourceCode.getText(around));
  }

  let whole: Node = node;

  while (
    whole.parent?.type === "MemberExpression" &&
    CHAINS.has(methodOf(whole.parent.parent) ?? "")
  ) {
    whole = whole.parent.parent;
  }

  const { parent } = whole;

  if (parent?.type === "UnaryExpression" && parent.operator === "void") return true;

  if (parent?.type !== "ExpressionStatement") return false;

  return (
    whole !== node ||
    valuesOf(context, receiver).some(
      (value) =>
        value.type === "AwaitExpression" && !HANDED_OVER.test(context.sourceCode.getText(value)),
    )
  );
}

function cleansUp(context: Context, node: Node): boolean {
  const isCloser = (name: string | null) =>
    CLOSER_NAME.test(name ?? "") && nodeReaches(context, node, REMOVES);

  return ancestorsOf(node).some((each) => {
    if (each.type === "TryStatement") {
      return each.finalizer !== null && isWithin(node, each.finalizer);
    }

    if (CLEANS_UP.test(calledName(each) ?? "")) return true;

    if (isFunction(each)) return isCloser(nameOf(namedBy(each)));

    if (each.type !== "MethodDefinition" && each.type !== "Property") return false;

    const { key } = each;

    return isCloser(nameOf(key));
  });
}

function runsOnFailure(node: Node): boolean {
  return ancestorsOf(node).some(
    (each) =>
      (each.type === "TryStatement" && each.finalizer !== null && isWithin(node, each.finalizer)) ||
      CLEANS_UP.test(calledName(each) ?? "") ||
      each.type === "Property" ||
      each.type === "MethodDefinition",
  );
}

function sameValue(context: Context, left: Node | undefined, right: Node | undefined): boolean {
  if (left === undefined || right === undefined) return false;

  const { sourceCode } = context;

  return (
    sourceCode.getText(left) === sourceCode.getText(right) &&
    variableOf(context, left) === variableOf(context, right)
  );
}

function removes(
  context: Context,
  removal: ESTree.CallExpression,
  listening: ESTree.CallExpression,
): boolean {
  const [event, listener] = removal.arguments;
  const [heard, seen] = listening.arguments;

  return (
    sameValue(context, event, heard) &&
    (methodOf(removal) === "removeAllListeners" || sameValue(context, listener, seen))
  );
}
