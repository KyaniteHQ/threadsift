import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree } from "@oxlint/plugins";

import { definitionOf } from "../shared/bindings.ts";
import {
  bindingOf,
  bodyOf,
  childCall,
  holderOf,
  importedCall,
  isGlobalCall,
  isKill,
  isParameter,
  namesIn,
  receiverNode,
  receiverOf,
  sourceOf,
  timerReaches,
  valueIn,
} from "../shared/tool-calls.ts";
import { endingOf, opensPage } from "../shared/tool-pages.ts";
import { countedIn, endsByClock, isBounded, pausesBy, pausesIn } from "../shared/tool-waits.ts";
import { calledMethod, enclosing, FUNCTIONS, someWithin } from "../shared/tree.ts";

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
const ENDINGS: ReadonlySet<unknown> = new Set(["close", "exit"]);

function isDuration(context: Context, value: Node | null): boolean {
  if (value === null) return false;

  const source = sourceOf(context, value);

  return source.type === "Literal"
    ? typeof source.value === "number" && source.value > 0
    : source.type !== "Identifier" || source.name !== "undefined";
}

function isController(context: Context, node: Node): boolean {
  const made = sourceOf(context, node);

  return (
    made.type === "NewExpression" &&
    made.callee.type === "Identifier" &&
    made.callee.name === "AbortController"
  );
}

function endsBySignal(context: Context, value: Node | null): boolean {
  if (value === null) return false;

  const source = sourceOf(context, value);

  if (source.type === "Literal") return false;
  if (source.type === "Identifier") {
    const declared = definitionOf(context, source)?.node;
    const from = declared?.type === "VariableDeclarator" ? declared.init : null;

    return source.name !== "undefined" && (from === null || !isController(context, from));
  }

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

  if (source.type !== "MemberExpression" || !isController(context, source.object)) return true;

  const owner = bindingOf(context, source.object);

  return (
    owner !== null &&
    timerReaches(
      context,
      (call) => calledMethod(call) === "abort" && bindingOf(context, receiverNode(call)) === owner,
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

function killsChild(context: Context, kill: Call, child: string | null): boolean {
  const target = receiverNode(kill);

  if (child === null || target?.type !== "Identifier" || isParameter(context, target)) return true;
  if (target.name !== "process") return bindingOf(context, target) === child;

  const [group] = kill.arguments;
  const names = group === undefined ? new Set<string>() : namesIn(context, group);

  return names.has(child) || ![...names].some((name) => startedNames(context).has(name));
}

function startedNames(context: Context): ReadonlySet<string> {
  const names = new Set<string>();

  someWithin(context.sourceCode.ast, (inner) => {
    const isStart = inner.type === "CallExpression" && childCall(context, inner) !== null;
    const name = isStart ? bindingOf(context, holderOf(inner)) : null;

    if (name !== null) names.add(name);

    return false;
  });

  return names;
}

function neverEnds(context: Context, call: Call): boolean {
  const name = childCall(context, call);
  const waits = WAITING_CHILDREN.has(name);

  if (!waits && !RUNNING_CHILDREN.has(name)) return false;
  if (call.arguments.some((each) => isDuration(context, valueIn(context, each, "timeout")))) {
    return false;
  }
  if (waits) return true;

  const child = bindingOf(context, holderOf(call));

  return (
    !call.arguments.some((each) =>
      name === "spawn" ? false : endsBySignal(context, valueIn(context, each, "signal")),
    ) && !timerReaches(context, (inner) => isKill(inner) && killsChild(context, inner, child))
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

function forces(context: Context, forced: Call, asked: Call): boolean {
  if (
    !isKill(forced) ||
    !forced.arguments.some((passed) => passed.type === "Literal" && passed.value === "SIGKILL")
  ) {
    return false;
  }

  const targets = [forced, asked].map((call) => receiverNode(call));

  if (targets.some((target) => target?.type !== "Identifier" || isParameter(context, target))) {
    return true;
  }

  const [one, other] = targets.map((target) => bindingOf(context, target));

  if (one !== other) return one === "process" || other === "process";
  if (one !== "process") return true;

  const [group, same] = [forced, asked].map((call) => call.arguments[0]);

  return (
    group === undefined ||
    same === undefined ||
    isParameter(context, group) ||
    isParameter(context, same) ||
    context.sourceCode.getText(group) === context.sourceCode.getText(same)
  );
}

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
      late: "This opens before its deadline starts, so an opening that never finishes holds the tool. Open it inside byDeadline (tools/sample-instance/rig.ts), and end what runs in it from a timer as well.",
      counted:
        "This wait adds up its pauses and leaves out the time that each try takes, so it can run far past its limit. Compare Date.now() with a deadline.",
      endless:
        "Nothing ends this wait when what it waits for never comes. Compare Date.now() with a deadline and throw after it.",
    },
  },
  createOnce(context) {
    const checkLoop = (loop: Loop): void => {
      if (!pausesIn(context, loop.body) || endsByClock(context, loop)) return;

      const counted = countedIn(context, loop);

      if (counted !== null) context.report({ node: counted, messageId: "counted" });
      else if (!isBounded(context, loop)) context.report({ node: loop, messageId: "endless" });
    };

    return {
      CallExpression(call) {
        if (lacksDeadline(context, call)) context.report({ node: call, messageId: "request" });
        if (neverEnds(context, call)) context.report({ node: call, messageId: "child" });

        if (
          asksToStop(context, call) &&
          !timerReaches(context, (inner) => forces(context, inner, call))
        ) {
          context.report({ node: call, messageId: "stop" });
        }

        const ending = opensPage(context, call) ? endingOf(context, call) : null;

        if (ending !== null) context.report({ node: call, messageId: ending });

        const scope = isRecursion(context, call);

        if (scope === null || !pausesIn(context, scope) || endsByClock(context, scope)) return;

        const summed = call.arguments.find(
          (passed) =>
            passed.type === "BinaryExpression" &&
            passed.operator === "+" &&
            pausesBy(context, scope, passed.right),
        );

        if (summed !== undefined) context.report({ node: summed, messageId: "counted" });
        else if (!isBounded(context, scope)) context.report({ node: call, messageId: "endless" });
      },
      DoWhileStatement: checkLoop,
      ForStatement: checkLoop,
      WhileStatement: checkLoop,
    };
  },
});
