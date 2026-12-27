import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree } from "@oxlint/plugins";

import { holdsKey, importedCall, isGlobalCall, isPause } from "../shared/tool-calls.ts";
import { calledMethod, enclosing, FUNCTIONS, someWithin } from "../shared/tree.ts";

type Node = ESTree.Node;

const SIGNAL: ReadonlySet<string> = new Set(["signal"]);
const TIMEOUT: ReadonlySet<string> = new Set(["timeout"]);
const CHILD_PROCESS: ReadonlySet<string> = new Set(["node:child_process"]);
const BROWSER_RUNS: ReadonlySet<string | null> = new Set(["newContext", "launchPersistentContext"]);
const TIMER = /\b(?:setTimeout|AbortSignal\.timeout)\(/u;

function asksToStop(call: ESTree.CallExpression): boolean {
  return (
    calledMethod(call) === "kill" &&
    call.arguments.some((passed) => passed.type === "Literal" && passed.value === "SIGTERM")
  );
}

function countedPause(context: Context, sum: ESTree.BinaryExpression): boolean {
  if (sum.operator !== "+" || sum.parent.type !== "CallExpression") return false;

  const scope = enclosing(sum, FUNCTIONS);
  const { left, right } = sum;

  if (scope === null || !("params" in scope)) return false;
  if (left.type !== "Identifier" || right.type !== "Identifier") return false;

  const itself = sum.parent.callee;
  const recursive = "id" in scope && itself.type === "Identifier" && scope.id?.name === itself.name;

  return (
    recursive &&
    someWithin(
      scope,
      (inner) =>
        inner.type === "CallExpression" &&
        isPause(context, inner) &&
        inner.arguments.some((passed) => someWithin(passed, (part) => names(part, right.name))),
    )
  );
}

function names(node: Node, name: string): boolean {
  return node.type === "Identifier" && node.name === name;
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
        "Nothing ends this process when it hangs. Pass timeout to spawn, or kill it from a timer in this module.",
      stop: "A process can ignore SIGTERM, and the wait for its end then never ends. Send SIGKILL from a timer in this module when it is still there after a grace time.",
      browser:
        "page.evaluate and newPage have no timeout of their own, so a page that never settles holds the tool. Close this browser context from a timer in this module, or draw through launchRig (tools/sample-instance/rig.ts).",
      counted:
        "This wait adds up its pauses and leaves out the time that each try takes, so it can run far past its limit. Compare Date.now() with a deadline.",
    },
  },
  createOnce(context) {
    return {
      CallExpression(call) {
        const { text } = context.sourceCode;

        if (isGlobalCall(context, call, "fetch") && !holdsKey(context, call.arguments[1], SIGNAL)) {
          context.report({ node: call, messageId: "request" });
        }

        if (
          importedCall(context, call, CHILD_PROCESS) === "spawn" &&
          !TIMER.test(text) &&
          !call.arguments.some((passed) => holdsKey(context, passed, TIMEOUT))
        ) {
          context.report({ node: call, messageId: "child" });
        }

        if (asksToStop(call) && !text.includes('"SIGKILL"')) {
          context.report({ node: call, messageId: "stop" });
        }

        if (BROWSER_RUNS.has(calledMethod(call)) && !TIMER.test(text)) {
          context.report({ node: call, messageId: "browser" });
        }
      },
      BinaryExpression(sum) {
        if (countedPause(context, sum)) context.report({ node: sum, messageId: "counted" });
      },
    };
  },
});
