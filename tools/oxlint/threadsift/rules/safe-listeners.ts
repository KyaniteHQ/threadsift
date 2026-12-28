import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree } from "@oxlint/plugins";

import { functionOf, importedFrom, resolved } from "../shared/bindings.ts";
import {
  bodyOf,
  calledMethod,
  childrenOf,
  enclosing,
  FUNCTIONS,
  propertyOf,
  someWithin,
} from "../shared/tree.ts";

type Node = ESTree.Node;

const LISTENERS: ReadonlySet<string | null> = new Set([
  "on",
  "once",
  "addListener",
  "addEventListener",
]);

const PROCESS_MODULES: ReadonlySet<string> = new Set(["node:child_process", "node:worker_threads"]);

const MAKERS: ReadonlySet<string | null> = new Set(["spawn", "fork", "Worker"]);

const TURNS: ReadonlySet<string | null> = new Set(["setImmediate", "queueMicrotask", "nextTick"]);

const HOLDERS: ReadonlySet<string> = new Set([...FUNCTIONS, "Program"]);

const CLASSES: ReadonlySet<string> = new Set(["ClassBody"]);

const MAX_CALLS = 3;

const SAFE_PARSERS: ReadonlySet<string> = new Set(["URL", "Date"]);

function isProcessMaker(context: Context, callee: Node): boolean {
  return MAKERS.has(importedFrom(context, callee, PROCESS_MODULES));
}

function listensFor(call: Node, name: string): boolean {
  if (call.type !== "CallExpression" || !LISTENERS.has(calledMethod(call))) return false;

  const [event] = call.arguments;

  return event?.type === "Literal" && event.value === name;
}

const ARRIVALS: ReadonlySet<string> = new Set(["data", "readable"]);

const KEEPS: ReadonlySet<string> = new Set(["add", "append", "concat", "push", "write"]);

const BRANCHES: ReadonlySet<string> = new Set([
  "ConditionalExpression",
  "IfStatement",
  "LogicalExpression",
  "SwitchStatement",
]);

const EVENT_MODULES: ReadonlySet<string> = new Set(["node:events"]);

function eventOf(context: Context, call: Node): string | null {
  if (call.type !== "CallExpression") return null;

  const isAwaited = importedFrom(context, call.callee, EVENT_MODULES) === "once";
  const event = isAwaited
    ? call.arguments[1]
    : LISTENERS.has(calledMethod(call))
      ? call.arguments[0]
      : undefined;

  return event?.type === "Literal" ? String(event.value) : null;
}

function outputsOf(context: Context): ReadonlySet<string> {
  const kept = new Set<string>();

  const collect = (inner: Node): boolean => {
    if (inner.type === "AssignmentExpression") kept.add(context.sourceCode.getText(inner.left));

    if (
      inner.type === "CallExpression" &&
      inner.callee.type === "MemberExpression" &&
      KEEPS.has(calledMethod(inner) ?? "")
    ) {
      kept.add(context.sourceCode.getText(inner.callee.object));
    }

    return false;
  };

  someWithin(context.sourceCode.ast, (each) => {
    if (ARRIVALS.has(eventOf(context, each) ?? "") && each.type === "CallExpression") {
      const [, listener] = each.arguments;
      const known = listener === undefined ? null : functionOf(context, listener);

      if (known !== null) someWithin(known, collect);
    }

    return false;
  });

  return kept;
}

function readsOutput(
  context: Context,
  node: Node,
  outputs: ReadonlySet<string>,
  depth = 0,
): boolean {
  if (
    (node.type === "Identifier" || node.type === "MemberExpression") &&
    outputs.has(context.sourceCode.getText(node))
  ) {
    return true;
  }

  if (node.type === "CallExpression" && depth < MAX_CALLS) {
    const called = functionOf(context, node.callee);
    const body = called === null ? null : bodyOf(called);

    if (
      body !== null &&
      enclosing(node, BRANCHES) === enclosing(enclosing(node, FUNCTIONS) ?? node, BRANCHES) &&
      readsOutput(context, body, outputs, depth + 1)
    ) {
      return true;
    }
  }

  return childrenOf(node).some(
    (child) => !FUNCTIONS.has(child.type) && readsOutput(context, child, outputs, depth),
  );
}

function outermostOf(start: Node): Node {
  let outermost = start;

  for (
    let scope = enclosing(start, HOLDERS);
    scope !== null && scope.type !== "Program";
    scope = enclosing(scope, HOLDERS)
  ) {
    outermost = scope;
  }

  return outermost;
}

function readsLater(context: Context, wait: Node, outputs: ReadonlySet<string>): boolean {
  const scope = outermostOf(wait);

  return (
    !someWithin(scope, (each) => ["close", "end"].includes(eventOf(context, each) ?? "")) &&
    someWithin(
      scope,
      (inner) =>
        inner.range[0] >= wait.range[1] &&
        inner.type === "Identifier" &&
        outputs.has(context.sourceCode.getText(inner)),
    )
  );
}

function readsTooSoon(context: Context, call: ESTree.CallExpression): boolean {
  const isExit = eventOf(context, call) === "exit";

  if (!isExit && !waitsOneTurn(call)) return false;

  const outputs = outputsOf(context);

  if (outputs.size === 0) return false;

  const listener = LISTENERS.has(calledMethod(call)) ? call.arguments[1] : call.arguments[0];
  const known = listener === undefined ? null : functionOf(context, listener);
  const body = known === null ? null : bodyOf(known);

  return body === null ? readsLater(context, call, outputs) : readsOutput(context, body, outputs);
}

function waitsOneTurn(call: ESTree.CallExpression): boolean {
  const name = call.callee.type === "Identifier" ? call.callee.name : propertyOf(call.callee);
  const [, delay] = call.arguments;

  return (
    TURNS.has(name) || (name === "setTimeout" && delay?.type === "Literal" && delay.value === 0)
  );
}

function runsAtOnce({ parent }: Node): boolean {
  return (
    parent?.type === "NewExpression" &&
    parent.callee.type === "Identifier" &&
    parent.callee.name === "Promise"
  );
}

function usesOf(scope: Node, text: string, context: Context): Array<Node> {
  return childrenOf(scope).flatMap((child) => {
    if (FUNCTIONS.has(child.type) && !text.startsWith("this.") && !runsAtOnce(child)) return [];

    return (child.type === "Identifier" || child.type === "MemberExpression") &&
      context.sourceCode.getText(child) === text
      ? [child]
      : usesOf(child, text, context);
  });
}

function isErrorListener(context: Context, use: Node): boolean {
  const { parent } = use;
  const call = parent?.parent;

  if (parent?.type === "CallExpression" && parent.callee !== use) {
    return importedFrom(context, parent.callee, EVENT_MODULES) === "once";
  }

  if (call?.type !== "CallExpression" || call.callee !== parent) return false;

  return listensFor(call, "error");
}

function readsPid(use: Node): boolean {
  return use.parent !== null && propertyOf(use.parent) === "pid";
}

function allowsNoPipe({ parent }: Node): boolean {
  const next = parent?.parent;

  return next?.type === "MemberExpression" && next.object === parent && next.optional;
}

function listensLate(context: Context, made: Node): boolean {
  const { parent } = made;

  const target =
    parent?.type === "VariableDeclarator"
      ? parent.id
      : parent?.type === "AssignmentExpression"
        ? parent.left
        : null;

  if (target === null) return parent?.type === "MemberExpression";

  if (target.type === "ObjectPattern") return true;

  const text = context.sourceCode.getText(target);
  const scope = text.startsWith("this.") ? enclosing(made, CLASSES) : enclosing(made, HOLDERS);

  if (scope === null) return false;

  const [first] = usesOf(scope, text, context)
    .filter((use) => use.range[0] > made.range[1] && !readsPid(use) && !allowsNoPipe(use))
    .toSorted((one, other) => one.range[0] - other.range[0]);

  return first === undefined || !isErrorListener(context, first);
}

function throwsIn(node: Node): Node | null {
  if (FUNCTIONS.has(node.type)) return null;

  if (node.type === "TryStatement" && node.handler !== null) {
    const { finalizer, handler } = node;

    return throwsIn(handler.body) ?? (finalizer === null ? null : throwsIn(finalizer));
  }

  if (node.type === "ThrowStatement") return node;

  if (calledMethod(node) === "parse" && node.type === "CallExpression") {
    const { callee } = node;
    const parser = callee.type === "MemberExpression" ? callee.object : null;

    if (parser?.type !== "Identifier" || !SAFE_PARSERS.has(parser.name)) return node;
  }

  for (const child of childrenOf(node)) {
    const found = throwsIn(child);

    if (found !== null) return found;
  }

  return null;
}

export const safeListenersRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Require the error listener of a child process or thread before anything else touches it, listeners that cannot throw, and the close event before the output of a process is read.",
    },
    messages: {
      errorFirst:
        "A process that could not start has no pipes and no error listener yet, so this line throws and the later error event ends the whole server. Make the error listener the first thing you attach.",
      throws:
        "A throw inside a listener reaches no caller: the wait it should have ended stays open, or the process ends. Use safeParse and settle the wait on the failure path, or catch it here.",
      turn: "Neither the exit event nor one more turn of the event loop proves that the output of a process has arrived, so the answer can be cut off. Read it on the close event.",
    },
  },
  createOnce(context) {
    const checkListener = (node: Node, given: Node) => {
      const listener = resolved(context, given);

      const body = bodyOf(listener);
      const thrown = body === null ? null : throwsIn(body);

      if (thrown !== null) {
        context.report({ node: listener === given ? thrown : node, messageId: "throws" });
      }
    };

    return {
      NewExpression(node) {
        if (isProcessMaker(context, node.callee) && listensLate(context, node)) {
          context.report({ node, messageId: "errorFirst" });
        }
      },
      CallExpression(call) {
        if (isProcessMaker(context, call.callee) && listensLate(context, call)) {
          context.report({ node: call, messageId: "errorFirst" });
        }

        if (readsTooSoon(context, call)) context.report({ node: call, messageId: "turn" });

        if (!LISTENERS.has(calledMethod(call))) return;

        for (const listener of call.arguments) checkListener(call, listener);
      },
      AssignmentExpression({ left, right }) {
        if (/^on[a-z]+$/u.test(propertyOf(left) ?? "")) checkListener(left, right);
      },
    };
  },
});
