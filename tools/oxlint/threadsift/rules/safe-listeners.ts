import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree } from "@oxlint/plugins";

import { importedFrom, resolved } from "../shared/bindings.ts";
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

const SAFE_PARSERS: ReadonlySet<string> = new Set(["URL", "Date"]);

function isProcessMaker(context: Context, callee: Node): boolean {
  return MAKERS.has(importedFrom(context, callee, PROCESS_MODULES));
}

function listensFor(call: Node, name: string): boolean {
  if (call.type !== "CallExpression" || !LISTENERS.has(calledMethod(call))) return false;

  const [event] = call.arguments;

  return event?.type === "Literal" && event.value === name;
}

function closesToo(context: Context, exit: ESTree.CallExpression): boolean {
  const listened = (call: Node): string | null =>
    call.type === "CallExpression" && call.callee.type === "MemberExpression"
      ? context.sourceCode.getText(call.callee.object)
      : null;

  return someWithin(
    enclosing(exit, HOLDERS) ?? context.sourceCode.ast,
    (each) => listensFor(each, "close") && listened(each) === listened(exit),
  );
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

function isErrorListener(use: Node): boolean {
  const { parent } = use;
  const call = parent?.parent;

  if (parent?.type === "CallExpression" && parent.callee !== use) {
    return parent.callee.type === "Identifier" && parent.callee.name === "once";
  }

  if (call?.type !== "CallExpression" || call.callee !== parent) return false;

  return listensFor(call, "error");
}

function readsPid(use: Node): boolean {
  return use.parent !== null && propertyOf(use.parent) === "pid";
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
    .filter((use) => use.range[0] > made.range[1] && !readsPid(use))
    .toSorted((one, other) => one.range[0] - other.range[0]);

  return first === undefined || !isErrorListener(first);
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
    let ownsProcess = false;

    const checkListener = (node: Node, given: Node) => {
      const listener = resolved(context, given);

      const body = bodyOf(listener);
      const thrown = body === null ? null : throwsIn(body);

      if (thrown !== null) {
        context.report({ node: listener === given ? thrown : node, messageId: "throws" });
      }
    };

    return {
      before() {
        ownsProcess = false;
      },
      ImportDeclaration(node) {
        if (node.source.value === "node:child_process" && node.importKind !== "type") {
          ownsProcess = true;
        }
      },
      NewExpression(node) {
        if (isProcessMaker(context, node.callee) && listensLate(context, node)) {
          context.report({ node, messageId: "errorFirst" });
        }
      },
      CallExpression(call) {
        if (isProcessMaker(context, call.callee) && listensLate(context, call)) {
          context.report({ node: call, messageId: "errorFirst" });
        }

        if (
          ownsProcess &&
          (waitsOneTurn(call) || (listensFor(call, "exit") && !closesToo(context, call)))
        ) {
          context.report({ node: call, messageId: "turn" });
        }

        if (!LISTENERS.has(calledMethod(call))) return;

        for (const listener of call.arguments) checkListener(call, listener);
      },
      AssignmentExpression({ left, right }) {
        if (/^on[a-z]+$/u.test(propertyOf(left) ?? "")) checkListener(left, right);
      },
    };
  },
});
