import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree } from "@oxlint/plugins";

import { definitionOf } from "../shared/bindings.ts";
import {
  bindingOf,
  bodyOf,
  childCall,
  holderOf,
  importedCall,
  initOf,
  isKill,
  isPause,
  isSame,
  reaches,
  receiverNode,
  receiverOf,
  sourceOf,
} from "../shared/tool-calls.ts";
import { calledMethod, enclosing, FUNCTIONS, propertyOf, someWithin } from "../shared/tree.ts";

type Node = ESTree.Node;
type Call = ESTree.CallExpression;

const FOLDER_MAKERS: ReadonlySet<string> = new Set(["mkdtemp", "mkdtempSync"]);
const PLAIN_MAKERS: ReadonlySet<string> = new Set(["mkdir", "mkdirSync"]);
const SPAWNS: ReadonlySet<string | null> = new Set(["fork", "spawn"]);
const LISTENS: ReadonlySet<string | null> = new Set(["addListener", "on", "once"]);
const EVENTS: ReadonlySet<string> = new Set(["node:events"]);
const HANDLES_SIGNALS = /\bSIGINT\b/u;
const CALLS: ReadonlySet<string> = new Set(["CallExpression"]);
const EXPORTS: ReadonlySet<string> = new Set(["ExportNamedDeclaration"]);
const POLLS: ReadonlySet<string> = new Set(["DoWhileStatement", "WhileStatement"]);

function listensForSignals(context: Context): boolean {
  const { ast } = context.sourceCode;

  return (
    HANDLES_SIGNALS.test(context.sourceCode.text) &&
    someWithin(
      ast,
      (inner) =>
        inner.type === "CallExpression" &&
        LISTENS.has(calledMethod(inner)) &&
        receiverOf(inner) === "process",
    )
  );
}

function fromHandler(context: Context, call: Call): boolean {
  if (call.callee.type !== "Identifier") return false;

  const parent = definitionOf(context, call.callee)?.parent;

  if (parent?.type !== "ImportDeclaration" || !parent.source.value.startsWith(".")) return false;

  const module = resolve(dirname(context.filename), parent.source.value);

  return existsSync(module) && HANDLES_SIGNALS.test(readFileSync(module, "utf8"));
}

function givenToHolder(context: Context, start: Node): boolean {
  for (let call = enclosing(start, CALLS); call !== null; call = enclosing(call, CALLS)) {
    if (call.type !== "CallExpression") return false;
    if (fromHandler(context, call)) return true;

    if (calledMethod(call) === "own" && call.callee.type === "MemberExpression") {
      const { object } = call.callee;
      const made = object.type === "Identifier" ? initOf(context, object) : null;

      return made === null;
    }
  }

  return false;
}

function killedOnAbort(context: Context, start: Node): boolean {
  const scope = enclosing(start, FUNCTIONS);

  return (
    scope !== null &&
    someWithin(scope, (inner) => {
      if (inner.type !== "CallExpression" || calledMethod(inner) !== "addEventListener") {
        return false;
      }

      const [event, run] = inner.arguments;
      const body = run === undefined ? null : bodyOf(context, run);

      return (
        event?.type === "Literal" &&
        event.value === "abort" &&
        body !== null &&
        reaches(context, body, isKill)
      );
    })
  );
}

function makesFolder(context: Context, call: Call): boolean {
  const { callee } = call;
  const name = callee.type === "Identifier" ? callee.name : calledMethod(call);

  if (name === null) return false;
  if (FOLDER_MAKERS.has(name)) return true;

  const [path] = call.arguments;

  return (
    PLAIN_MAKERS.has(name) &&
    path !== undefined &&
    someWithin(
      sourceOf(context, path),
      (inner) =>
        inner.type === "CallExpression" &&
        inner.callee.type === "Identifier" &&
        inner.callee.name === "tmpdir",
    )
  );
}

function isReturned(call: Call): boolean {
  const holder = call.parent.type === "AwaitExpression" ? call.parent.parent : call.parent;

  return holder.type === "ReturnStatement" || holder.type === "ArrowFunctionExpression";
}

const handedOn = (call: Call): boolean => isReturned(call) && enclosing(call, EXPORTS) !== null;

function blocksSignals(call: Call): boolean {
  const scope = enclosing(call, FUNCTIONS);

  return scope !== null && "async" in scope && !scope.async && !isReturned(call);
}

function isDetached({ key, value }: Extract<Node, { type: "Property" }>): boolean {
  return (
    key.type === "Identifier" &&
    key.name === "detached" &&
    value.type === "Literal" &&
    value.value === true
  );
}

const listensForError = (call: Call): boolean => {
  const [event] = call.arguments;

  return LISTENS.has(calledMethod(call)) && event?.type === "Literal" && event.value === "error";
};

function hears(context: Context, child: string, scope: Node, depth = 2): boolean {
  return someWithin(scope, (inner) => {
    if (inner.type !== "CallExpression") return false;
    if (listensForError(inner)) return bindingOf(context, rootOf(inner)) === child;

    const at = inner.arguments.findIndex((passed) => bindingOf(context, passed) === child);

    if (at === -1) return false;
    if (importedCall(context, inner, EVENTS) === "once") return true;

    const body = bodyOf(context, inner.callee);
    const parameter = body !== null && "params" in body ? body.params[at] : undefined;
    const name = bindingOf(context, parameter);

    return depth > 0 && body !== null && name !== null && hears(context, name, body, depth - 1);
  });
}

function rootOf(call: Call): Node | null {
  const receiver = receiverNode(call);

  return receiver?.type === "CallExpression" && LISTENS.has(calledMethod(receiver))
    ? rootOf(receiver)
    : receiver;
}

function hearsError(context: Context, call: Call): boolean {
  const { ast } = context.sourceCode;
  const holder = bindingOf(context, holderOf(call));

  if (holder !== null) return hears(context, holder, ast);

  for (let node: Node | null = call.parent; node !== null; node = node.parent) {
    if (node.type === "CallExpression") {
      if (listensForError(node) || importedCall(context, node, EVENTS) === "once") return true;

      const at = node.arguments.findIndex((passed) => isSame(passed, call));
      const body = bodyOf(context, node.callee);
      const parameter = body !== null && "params" in body ? body.params[at] : undefined;
      const name = bindingOf(context, parameter);

      return body !== null && name !== null && hears(context, name, body);
    }
    if (node.type === "VariableDeclarator" || node.type === "Property") {
      const kept = "key" in node ? node.key : null;

      return (
        kept?.type === "Identifier" &&
        someWithin(
          ast,
          (inner) =>
            inner.type === "CallExpression" &&
            listensForError(inner) &&
            propertyOf(receiverNode(inner) ?? inner) === kept.name,
        )
      );
    }
    if (FUNCTIONS.has(node.type)) return isReturned(call) && callersHear(context, node);
  }

  return false;
}

function callersHear(context: Context, maker: Node): boolean {
  let made = 0;
  let heard = 0;

  someWithin(context.sourceCode.ast, (inner) => {
    const body = inner.type === "CallExpression" ? bodyOf(context, inner.callee) : null;

    if (inner.type === "CallExpression" && body !== null && isSame(body, maker)) {
      made += 1;
      heard += hearsError(context, inner) ? 1 : 0;
    }

    return false;
  });

  return made > 0 && made === heard;
}

function killedBefore(context: Context, wait: ESTree.AwaitExpression): boolean {
  const statement = wait.parent;
  const block = statement.parent;

  if (statement.type !== "ExpressionStatement") return false;
  if (block?.type !== "BlockStatement" && block?.type !== "Program") return false;
  if (POLLS.has(block.parent?.type ?? "")) return false;

  return block.body
    .slice(0, block.body.indexOf(statement))
    .some((earlier) => reaches(context, earlier, isKill));
}

export const toolCleanupRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Require a tool to clean up on Ctrl-C as well, and to await the end of a process that it stops.",
    },
    messages: {
      signal:
        "Ctrl-C and SIGTERM skip finally, so they leave this behind. Do the work in inScratch (tools/sample-instance/scratch.ts), or hand it to held.own, which release it on a signal too.",
      unheard:
        'A program that cannot start sends only an error event. With no listener the event ends the tool at once, before any cleanup. Await once(child, "spawn"), or listen for "error" on this child in the function that starts it.',
      settled:
        "A fixed pause does not prove that the process has ended, so the cleanup can run under it. Await its exit event, with SIGKILL from a timer.",
    },
  },
  createOnce(context) {
    return {
      CallExpression(call) {
        if (
          makesFolder(context, call) &&
          !handedOn(call) &&
          !blocksSignals(call) &&
          !listensForSignals(context) &&
          !givenToHolder(context, call)
        ) {
          context.report({ node: call, messageId: "signal" });
        }

        if (SPAWNS.has(childCall(context, call)) && !hearsError(context, call)) {
          context.report({ node: call, messageId: "unheard" });
        }
      },
      Property(property) {
        const call = enclosing(property, CALLS);
        const givenAway = call?.type === "CallExpression" && handedOn(call);

        if (
          isDetached(property) &&
          !givenAway &&
          !listensForSignals(context) &&
          !killedOnAbort(context, property) &&
          !givenToHolder(context, property)
        ) {
          context.report({ node: property, messageId: "signal" });
        }
      },
      AwaitExpression(wait) {
        if (isPause(context, wait.argument) && killedBefore(context, wait)) {
          context.report({ node: wait, messageId: "settled" });
        }
      },
    };
  },
});
