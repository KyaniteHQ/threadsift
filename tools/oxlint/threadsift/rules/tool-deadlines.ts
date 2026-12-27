import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree } from "@oxlint/plugins";

import { definitionOf } from "../shared/bindings.ts";
import {
  bodyOf,
  childCall,
  importedCall,
  initOf,
  isGlobalCall,
  isKill,
  isPause,
  receiverOf,
  sourceOf,
  timerReaches,
  valueIn,
} from "../shared/tool-calls.ts";
import { calledMethod, enclosing, FUNCTIONS, propertyOf, someWithin } from "../shared/tree.ts";

type Node = ESTree.Node;
type Call = ESTree.CallExpression;
type Loop = ESTree.DoWhileStatement | ESTree.ForStatement | ESTree.WhileStatement;

const HTTP: ReadonlySet<string> = new Set(["node:http", "node:https"]);
const HTTP_CALLS: ReadonlySet<string | null> = new Set(["get", "request"]);
const WAITING_CHILDREN: ReadonlySet<string | null> = new Set([
  "execFileSync",
  "execSync",
  "spawnSync",
]);
const RUNNING_CHILDREN: ReadonlySet<string | null> = new Set(["exec", "execFile", "fork", "spawn"]);
const BROWSER_RUNS: ReadonlySet<string | null> = new Set(["launchPersistentContext", "newContext"]);
const CLOSERS: ReadonlySet<string | null> = new Set(["abort", "close", "kill", "reject"]);
const CLOCKS: ReadonlySet<string | null> = new Set(["aborted", "now", "throwIfAborted"]);
const COMPARISONS: ReadonlySet<string> = new Set(["<", "<=", ">", ">="]);
const ENDINGS: ReadonlySet<unknown> = new Set(["close", "exit"]);
const PROMISES: ReadonlySet<string> = new Set(["NewExpression"]);

function isDuration(context: Context, value: Node | null): boolean {
  if (value === null) return false;

  const source = sourceOf(context, value);

  return source.type === "Literal"
    ? typeof source.value === "number" && source.value > 0
    : source.type !== "Identifier" || source.name !== "undefined";
}

function endsBySignal(context: Context, value: Node | null): boolean {
  if (value === null) return false;

  const source = sourceOf(context, value);

  if (source.type === "Literal") return false;
  if (source.type === "Identifier") return source.name !== "undefined";

  if (source.type === "ConditionalExpression") {
    return endsBySignal(context, source.consequent) && endsBySignal(context, source.alternate);
  }

  if (calledMethod(source) === "any" && source.type === "CallExpression") {
    const [signals] = source.arguments;

    return (
      signals?.type !== "ArrayExpression" ||
      signals.elements.some((signal) => signal !== null && endsBySignal(context, signal))
    );
  }

  if (source.type !== "MemberExpression" || source.object.type !== "Identifier") return true;

  const owner = source.object;
  const made = initOf(context, owner);

  return (
    made?.type !== "NewExpression" ||
    timerReaches(
      context,
      (call) => calledMethod(call) === "abort" && receiverOf(call) === owner.name,
    )
  );
}

function lacksDeadline(context: Context, call: Call): boolean {
  if (isGlobalCall(context, call, "fetch")) {
    const [target, options] = call.arguments;
    const request = target === undefined ? null : sourceOf(context, target);
    const built = request?.type === "NewExpression" ? request.arguments[1] : undefined;

    return ![options, built].some((each) =>
      endsBySignal(context, valueIn(context, each, "signal")),
    );
  }

  return (
    HTTP_CALLS.has(importedCall(context, call, HTTP)) &&
    !call.arguments.some((each) => endsBySignal(context, valueIn(context, each, "signal")))
  );
}

function heldBy(call: Call): string | null {
  const { parent } = call;

  return parent.type === "VariableDeclarator" && parent.id.type === "Identifier"
    ? parent.id.name
    : null;
}

function neverEnds(context: Context, call: Call): boolean {
  const name = childCall(context, call);
  const waits = WAITING_CHILDREN.has(name);

  if (!waits && !RUNNING_CHILDREN.has(name)) return false;
  if (call.arguments.some((each) => isDuration(context, valueIn(context, each, "timeout")))) {
    return false;
  }
  if (waits) return true;

  const holder = heldBy(call);
  const others = new Set([holder, "process", null]);

  return (
    !call.arguments.some((each) =>
      name === "spawn" ? false : endsBySignal(context, valueIn(context, each, "signal")),
    ) &&
    !timerReaches(
      context,
      (inner) => isKill(inner) && (holder === null || others.has(receiverOf(inner))),
    )
  );
}

function asksToStop(context: Context, call: Call): boolean {
  if (!isKill(call)) return false;
  if (call.arguments.some((passed) => passed.type === "Literal" && passed.value === "SIGTERM")) {
    return true;
  }

  const silent = call.arguments.length === (receiverOf(call) === "process" ? 1 : 0);

  return (
    silent &&
    someWithin(
      context.sourceCode.ast,
      (inner) =>
        inner.type === "CallExpression" &&
        inner.arguments.some((passed) => passed.type === "Literal" && ENDINGS.has(passed.value)),
    )
  );
}

const forces = (call: Call): boolean =>
  isKill(call) &&
  call.arguments.some((passed) => passed.type === "Literal" && passed.value === "SIGKILL");

function rejects(context: Context, call: Call): boolean {
  if (call.callee.type !== "Identifier") return false;

  const executor = definitionOf(context, call.callee)?.node;
  const second = executor !== undefined && "params" in executor ? executor.params[1] : undefined;

  return (
    second?.type === "Identifier" &&
    second.name === call.callee.name &&
    executor?.parent?.type !== undefined &&
    PROMISES.has(executor.parent.type)
  );
}

function opensPage(context: Context, call: Call): boolean {
  const method = calledMethod(call);

  if (BROWSER_RUNS.has(method)) return true;
  if (method !== "newPage" || call.callee.type !== "MemberExpression") return false;

  const { object } = call.callee;

  if (object.type !== "Identifier") return false;
  if (calledMethod(sourceOf(context, object)) === "launch") return true;

  const definition = definitionOf(context, object);
  const named = definition?.name.type === "Identifier" ? definition.name.typeAnnotation : null;

  return (
    named?.typeAnnotation.type === "TSTypeReference" &&
    named.typeAnnotation.typeName.type === "Identifier" &&
    named.typeAnnotation.typeName.name === "Browser"
  );
}

const readsClock = (node: Node): boolean => CLOCKS.has(propertyOf(node));

const pausesIn = (context: Context, node: Node): boolean =>
  someWithin(node, (inner) => inner.type === "AwaitExpression" && isPause(context, inner.argument));

function pausesBy(context: Context, scope: Node, amount: Node): boolean {
  const same = (part: Node): boolean =>
    (amount.type === "Identifier" && part.type === "Identifier" && part.name === amount.name) ||
    (amount.type === "Literal" && part.type === "Literal" && part.value === amount.value);

  return someWithin(
    scope,
    (inner) =>
      isPause(context, inner) &&
      "arguments" in inner &&
      inner.arguments.some((passed) => someWithin(passed, same)),
  );
}

function countedIn(context: Context, loop: Loop): Node | null {
  const { test } = loop;

  if (
    test !== null &&
    someWithin(test, (part) => part.type === "BinaryExpression" && part.operator === "/")
  ) {
    return test;
  }

  let counted: Node | null = null;

  someWithin(loop, (inner) => {
    if (
      inner.type !== "AssignmentExpression" ||
      inner.operator !== "+=" ||
      !pausesBy(context, loop, inner.right)
    ) {
      return false;
    }
    counted = inner;

    return true;
  });

  return counted;
}

const isBounded = (node: Node): boolean =>
  someWithin(
    node,
    (part) =>
      readsClock(part) || (part.type === "BinaryExpression" && COMPARISONS.has(part.operator)),
  );

function isRecursion(context: Context, call: Call): Node | null {
  const scope = enclosing(call, FUNCTIONS);

  return scope !== null && bodyOf(context, call.callee) === scope ? scope : null;
}

export const toolDeadlinesRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Require a deadline on every request, child process, browser run and poll of a tool, so that a hang fails instead of holding a job.",
    },
    messages: {
      request:
        "This request has no deadline, and a server that accepts it without an answer holds the tool for ever. Pass signal: AbortSignal.timeout(...).",
      child:
        "Nothing ends this process when it hangs. Pass timeout in its options, or kill it from a timer in this module.",
      stop: "A process can ignore SIGTERM, and the wait for its end then never ends. Send SIGKILL from a timer in this module when it is still there after a grace time.",
      browser:
        "page.evaluate and newPage have no timeout of their own, so a page that never settles holds the tool. Close this browser context from a timer in this module, or draw through launchRig (tools/sample-instance/rig.ts).",
      counted:
        "This wait adds up its pauses and leaves out the time that each try takes, so it can run far past its limit. Compare Date.now() with a deadline.",
      endless:
        "Nothing ends this wait when what it waits for never comes. Compare Date.now() with a deadline and throw after it.",
    },
  },
  createOnce(context) {
    const checkLoop = (loop: Loop): void => {
      if (!pausesIn(context, loop.body) || someWithin(loop, readsClock)) return;

      const counted = countedIn(context, loop);

      if (counted !== null) context.report({ node: counted, messageId: "counted" });
      else if (!isBounded(loop)) context.report({ node: loop, messageId: "endless" });
    };

    return {
      CallExpression(call) {
        if (lacksDeadline(context, call)) context.report({ node: call, messageId: "request" });
        if (neverEnds(context, call)) context.report({ node: call, messageId: "child" });

        if (asksToStop(context, call) && !timerReaches(context, forces)) {
          context.report({ node: call, messageId: "stop" });
        }

        if (
          opensPage(context, call) &&
          !timerReaches(
            context,
            (inner) => CLOSERS.has(calledMethod(inner)) || rejects(context, inner),
          )
        ) {
          context.report({ node: call, messageId: "browser" });
        }

        const scope = isRecursion(context, call);

        if (scope === null || !pausesIn(context, scope) || someWithin(scope, readsClock)) return;

        const summed = call.arguments.find(
          (passed) =>
            passed.type === "BinaryExpression" &&
            passed.operator === "+" &&
            pausesBy(context, scope, passed.right),
        );

        if (summed !== undefined) context.report({ node: summed, messageId: "counted" });
        else if (!isBounded(scope)) context.report({ node: call, messageId: "endless" });
      },
      DoWhileStatement: checkLoop,
      ForStatement: checkLoop,
      WhileStatement: checkLoop,
    };
  },
});
