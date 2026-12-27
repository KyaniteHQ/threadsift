import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree } from "@oxlint/plugins";

import { importedCall, isKill, isPause, reaches } from "../shared/tool-calls.ts";
import { calledMethod, enclosing, FUNCTIONS } from "../shared/tree.ts";

type Node = ESTree.Node;

const FOLDER_MAKERS: ReadonlySet<string> = new Set(["mkdtemp", "mkdtempSync"]);
const CHILD_PROCESS: ReadonlySet<string> = new Set(["node:child_process"]);
const HEARS_ERROR = /["']error["']|\bonce\(/u;
const HANDLES_SIGNALS = /\bSIGINT\b/u;
const CALLS: ReadonlySet<string> = new Set(["CallExpression"]);
const EXPORTS: ReadonlySet<string> = new Set(["ExportNamedDeclaration"]);
const LOOPS: ReadonlySet<string> = new Set([
  "DoWhileStatement",
  "ForOfStatement",
  "ForStatement",
  "WhileStatement",
]);

function importsHandler(program: ESTree.Program, filename: string): boolean {
  return program.body.some((statement) => {
    if (statement.type !== "ImportDeclaration" || !statement.source.value.startsWith(".")) {
      return false;
    }

    const module = resolve(dirname(filename), statement.source.value);

    return existsSync(module) && HANDLES_SIGNALS.test(readFileSync(module, "utf8"));
  });
}

function endsOnSignal(context: Context): boolean {
  const { ast, text } = context.sourceCode;

  return (
    HANDLES_SIGNALS.test(text) ||
    (/\.own\(/u.test(text) && !text.includes("resources()")) ||
    importsHandler(ast, context.filename)
  );
}

function makesFolder(call: ESTree.CallExpression): boolean {
  const { callee } = call;
  const name = callee.type === "Identifier" ? callee.name : calledMethod(call);

  return name !== null && FOLDER_MAKERS.has(name);
}

function handedOn(call: ESTree.CallExpression): boolean {
  const holder = call.parent.type === "AwaitExpression" ? call.parent.parent : call.parent;
  const returned = holder.type === "ReturnStatement" || holder.type === "ArrowFunctionExpression";

  return returned && enclosing(call, EXPORTS) !== null;
}

function blocksSignals(call: ESTree.CallExpression): boolean {
  const scope = enclosing(call, FUNCTIONS);

  return scope !== null && "async" in scope && !scope.async;
}

function isDetached({ key, value }: Extract<Node, { type: "Property" }>): boolean {
  return (
    key.type === "Identifier" &&
    key.name === "detached" &&
    value.type === "Literal" &&
    value.value === true
  );
}

function killedBefore(context: Context, wait: ESTree.AwaitExpression): boolean {
  const statement = wait.parent;
  const block = statement.parent;

  if (statement.type !== "ExpressionStatement" || block?.type !== "BlockStatement") return false;
  if (enclosing(wait, LOOPS) !== null) return false;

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
        'A program that cannot start sends only an error event. With no listener the event ends the tool at once, before any cleanup. Await once(child, "spawn"), or listen for "error", in this module.',
      settled:
        "A fixed pause does not prove that the process has ended, so the cleanup can run under it. Await its exit event, with SIGKILL from a timer.",
    },
  },
  createOnce(context) {
    return {
      CallExpression(call) {
        if (
          makesFolder(call) &&
          !handedOn(call) &&
          !blocksSignals(call) &&
          !endsOnSignal(context)
        ) {
          context.report({ node: call, messageId: "signal" });
        }

        if (
          importedCall(context, call, CHILD_PROCESS) === "spawn" &&
          !HEARS_ERROR.test(context.sourceCode.text)
        ) {
          context.report({ node: call, messageId: "unheard" });
        }
      },
      Property(property) {
        const call = enclosing(property, CALLS);
        const givenAway = call?.type === "CallExpression" && handedOn(call);

        if (isDetached(property) && !givenAway && !endsOnSignal(context)) {
          context.report({ node: property, messageId: "signal" });
        }
      },
      AwaitExpression(wait) {
        const call = wait.argument;

        if (
          call.type === "CallExpression" &&
          isPause(context, call) &&
          killedBefore(context, wait)
        ) {
          context.report({ node: wait, messageId: "settled" });
        }
      },
    };
  },
});
