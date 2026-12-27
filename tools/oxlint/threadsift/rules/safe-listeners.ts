import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree } from "@oxlint/plugins";

import { definitionOf } from "../shared/bindings.ts";
import { calledMethod, childrenOf, enclosing, FUNCTIONS, propertyOf } from "../shared/tree.ts";

type Node = ESTree.Node;

const LISTENERS: ReadonlySet<string | null> = new Set([
  "on",
  "once",
  "addListener",
  "addEventListener",
]);

const PROCESS_MODULES: ReadonlySet<string> = new Set(["node:child_process", "node:worker_threads"]);

const MAKERS: ReadonlySet<string> = new Set(["spawn", "fork", "Worker"]);

const TURNS: ReadonlySet<string> = new Set(["setImmediate", "queueMicrotask"]);

const HOLDERS: ReadonlySet<string> = new Set([...FUNCTIONS, "Program"]);

const CLASSES: ReadonlySet<string> = new Set(["ClassBody"]);

const SAFE_PARSERS: ReadonlySet<string> = new Set(["URL", "Date"]);

function isProcessMaker(context: Context, callee: Node): boolean {
  if (callee.type !== "Identifier" || !MAKERS.has(callee.name)) return false;

  const parent = definitionOf(context, callee)?.parent;

  return parent?.type === "ImportDeclaration" && PROCESS_MODULES.has(parent.source.value);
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

  const [event] = call.arguments;

  return LISTENERS.has(calledMethod(call)) && event?.type === "Literal" && event.value === "error";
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

  if (target === null) return false;

  const text = context.sourceCode.getText(target);
  const scope = text.startsWith("this.") ? enclosing(made, CLASSES) : enclosing(made, HOLDERS);

  if (scope === null) return false;

  const [first] = usesOf(scope, text, context)
    .filter((use) => use.range[0] > made.range[1] && !readsPid(use))
    .toSorted((one, other) => one.range[0] - other.range[0]);

  return first !== undefined && !isErrorListener(first);
}

function throwsIn(node: Node): Node | null {
  if (FUNCTIONS.has(node.type)) return null;

  if (node.type === "TryStatement" && node.handler !== null) return throwsIn(node.handler.body);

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
      turn: "One more turn of the event loop does not prove that the output of a process has arrived, so the answer can be cut off. Read it on the close event.",
    },
  },
  createOnce(context) {
    let ownsProcess = false;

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

        if (ownsProcess && call.callee.type === "Identifier" && TURNS.has(call.callee.name)) {
          context.report({ node: call, messageId: "turn" });
        }

        if (!LISTENERS.has(calledMethod(call))) return;

        for (const listener of call.arguments) {
          if (
            (listener.type === "ArrowFunctionExpression" ||
              listener.type === "FunctionExpression") &&
            listener.body !== null
          ) {
            const thrown = throwsIn(listener.body);

            if (thrown !== null) context.report({ node: thrown, messageId: "throws" });
          }
        }
      },
    };
  },
});
