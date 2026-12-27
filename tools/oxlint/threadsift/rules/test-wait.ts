import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree } from "@oxlint/plugins";

import { nodeReaches } from "../shared/called-source.ts";
import { STATE_TABLE } from "../shared/marker-tables.ts";
import {
  ancestorsOf,
  calledName,
  functionAround,
  initOf,
  isFunction,
  isWithin,
  methodOf,
  nameOf,
  namedBy,
  readsOf,
  receiverOf,
  resolved,
  siblingsOf,
  statementOf,
  unwrapped,
  valuesOf,
  variableOf,
} from "../shared/test-syntax.ts";

type Node = ESTree.Node;

type Loop =
  | ESTree.ForStatement
  | ESTree.ForOfStatement
  | ESTree.WhileStatement
  | ESTree.DoWhileStatement;

const LOOPS = new Set(["ForStatement", "ForOfStatement", "WhileStatement", "DoWhileStatement"]);

const PURE_TIMER =
  /^new Promise(?:<\w+>)?\(\(?(\w+)\)? => (?:setTimeout\(\1, [^()]+\)|\{\s*setTimeout\(\1, [^()]+\);\s*\})\)$/u;

const EQUALS = new Set(["equal", "strictEqual", "deepEqual", "deepStrictEqual"]);

const EXPECTS_SAME = new Set(["toBe", "toEqual", "toStrictEqual"]);

const EXPECTS_ABSENT =
  /\bexpect\b[^;]*\.(?:not\.\w+\(|(?:toBeHidden|toBeEmpty|toBeNull|toBeUndefined|toBeFalsy)\(|(?:toHaveCount|toHaveLength)\(0\))/u;

const EMPTY = /^(?:0|""|null|undefined|false|\[\]|\{\}|"\[\]")$/u;

const BOUNDED = /\bPromise\.race\(|\bAbortSignal\b|\bsignal\b|\btimeout\s*:/u;

const CLOCK = /\b(?:Date|performance)\.now\(|\bdeadline\b/iu;

const SLEEPS = /^(?:delay|sleep|pause|wait)$/u;

const PAUSES =
  /\b(?:setTimeout|delay|sleep|pause|runFor|setImmediate|waitForTimeout|advanceTimers\w*)\(/u;

const NAMED_STATE = String.raw`\b(?:state|status|attempts|revision)\b`;

const IN_SQL = String.raw`[^"'\x60;]*`;

const UNGUARDED_SQL = new RegExp(
  String.raw`\b(?:update\s+${STATE_TABLE}\s+set|delete\s+from\s+${STATE_TABLE})\b(?!${IN_SQL}\bwhere\b${IN_SQL}${NAMED_STATE})`,
  "iu",
);

const UNGUARDED_QUERY = new RegExp(
  String.raw`\.(?:update\((?:\w+\.)?${STATE_TABLE}\)\s*\.set|delete\((?:\w+\.)?${STATE_TABLE}\)\s*\.where)\((?![^;]*\.where\([^;]*${NAMED_STATE})`,
  "u",
);

const POLLS = /^(?:until|poll|toPass|waitFor|waitUntil|eventually)\w*$/u;

const WAITS_FOR_JOB = /\b(?:settledItem|settled|until)\(|\.poll\(|\bwaitFor\(/u;

const SAVES = /["'`]POST["'`]|\.post\(/u;

const DRAINS = /\.(?:read|next)\(\)$/u;

const JOB_SLOTS = 4;

function isTimerImport(context: Context, callee: Node): boolean {
  const definition = variableOf(context, callee)?.defs[0];

  if (definition?.type !== "ImportBinding") return false;

  const { node, parent } = definition;

  return (
    node.type === "ImportSpecifier" &&
    node.imported.type === "Identifier" &&
    node.imported.name === "setTimeout" &&
    parent?.type === "ImportDeclaration" &&
    parent.source.value === "node:timers/promises"
  );
}

function isSleep(context: Context, awaited: Node): boolean {
  if (awaited.type === "NewExpression") {
    return PURE_TIMER.test(context.sourceCode.getText(awaited));
  }

  if (awaited.type !== "CallExpression") return false;

  return methodOf(awaited) === "waitForTimeout" || isTimerImport(context, awaited.callee);
}

function isRepeated(context: Context, node: Node): boolean {
  const around = functionAround(node);
  const above = ancestorsOf(node);
  const inside = around === null ? above : above.slice(0, above.indexOf(around));

  if (inside.some((each) => LOOPS.has(each.type))) return true;

  if (around === null) return false;

  const named = namedBy(around);

  return (
    named !== null &&
    (variableOf(context, named)?.references ?? []).some(({ identifier }) =>
      isWithin(identifier, around),
    )
  );
}

function isUnchanged(context: Context, actual: Node, expected: Node, sleep: Node): boolean {
  const { sourceCode } = context;

  if (EMPTY.test(sourceCode.getText(expected))) return true;

  const before = initOf(context, expected);

  return (
    before !== null &&
    before.range[1] <= sleep.range[0] &&
    sourceCode.getText(unwrapped(before)) === sourceCode.getText(unwrapped(actual))
  );
}

function wasClaimedBefore(context: Context, claim: Node, sleep: Node): boolean {
  const { sourceCode } = context;
  const from = functionAround(sleep)?.range[0] ?? 0;

  return sourceCode.getText().slice(from, sleep.range[0]).includes(sourceCode.getText(claim));
}

function showsNoChange(context: Context, step: Node, sleep: Node): boolean {
  if (step.type !== "ExpressionStatement") return false;

  const claim = unwrapped(step.expression);

  if (claim.type !== "CallExpression") return false;

  const name = calledName(claim) ?? "";
  const receiver = receiverOf(claim);
  const isExpect = receiver !== null && calledName(receiver) === "expect";
  const isAssert = receiver?.type === "Identifier" ? receiver.name === "assert" : name === "assert";

  if (EXPECTS_ABSENT.test(context.sourceCode.getText(claim))) return true;

  if (!isExpect && !isAssert) return false;

  if (wasClaimedBefore(context, step, sleep)) return true;

  const [first, second] = claim.arguments;

  if (first === undefined) return false;

  if (isExpect && receiver.type === "CallExpression") {
    const [actual] = receiver.arguments;

    return (
      actual !== undefined && EXPECTS_SAME.has(name) && isUnchanged(context, actual, first, sleep)
    );
  }

  if (EQUALS.has(name)) return second !== undefined && isUnchanged(context, first, second, sleep);

  return (
    (name === "ok" || name === "assert") &&
    first.type === "UnaryExpression" &&
    first.operator === "!"
  );
}

function writesUnguarded(context: Context, step: Node): boolean {
  return nodeReaches(context, step, UNGUARDED_SQL) || nodeReaches(context, step, UNGUARDED_QUERY);
}

function isGiven(context: Context, callee: Node): boolean {
  return variableOf(context, callee)?.defs[0]?.type === "Parameter";
}

function nameAround(around: Node): string | null {
  return isFunction(around) ? nameOf(namedBy(around)) : null;
}

function loopAround(node: Node): Node | null {
  const around = functionAround(node);

  return (
    ancestorsOf(node).find(
      (each) => LOOPS.has(each.type) && (around === null || isWithin(each, around)),
    ) ?? null
  );
}

export const testWaitRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Refuse a wait of a test that depends on how fast the machine is: a sleep that orders steps, a poll that can hang or that writes, a retry without a pause, and saves that wait behind each other.",
    },
    messages: {
      sleep:
        "A sleep that lets something else happen first fails on a slow machine. Wait for the thing itself with until, a promise or an event. Only a claim that nothing came or nothing changed can follow a sleep: an empty value, or a value that was read or claimed before it.",
      unbounded:
        "This poll looks at its deadline only between two reads, so a read that never answers hangs the test. Use until (test/library-fixtures.ts) or expect.poll, or give the read a time limit of its own.",
      writes:
        "This write runs again on every poll and does not name the state it expects, so it can change a row that the code under test has just moved on. Name the state in its where clause, or do the write once.",
      together:
        "Items saved together wait behind each other for a job slot, and the wait of the last one runs out under load. Save them one after another with inOrder or pasteInOrder.",
      retry: "All tries can fall into the same short outage. Pause between them, longer each time.",
    },
  },
  createOnce(context) {
    function checkSleep(node: ESTree.AwaitExpression): void {
      if (isRepeated(context, node)) {
        checkPoll(node);

        return;
      }

      const { list, at } = siblingsOf(statementOf(node));
      const next = list[at + 1];

      if (next === undefined || !showsNoChange(context, next, node)) {
        context.report({ node, messageId: "sleep" });
      }
    }

    function checkPoll(node: ESTree.AwaitExpression): void {
      const { sourceCode } = context;
      const around = functionAround(node);

      if (around === null) return;

      const text = sourceCode.getText(around);

      if (BOUNDED.test(text) || !CLOCK.test(text)) return;

      const loop = loopAround(node);

      const read = awaits.find(
        ({ argument }) =>
          argument.type === "CallExpression" &&
          functionAround(argument) === around &&
          (loop === null || isWithin(argument, loop)) &&
          !isSleep(context, argument) &&
          !SLEEPS.test(calledName(argument) ?? "") &&
          !(argument.callee.type === "Identifier" && argument.callee.name === nameAround(around)) &&
          (isGiven(context, argument.callee) || !nodeReaches(context, argument, BOUNDED)),
      );

      if (read !== undefined) context.report({ node: read, messageId: "unbounded" });
    }

    const awaits: Array<ESTree.AwaitExpression> = [];
    const statements: Array<ESTree.ExpressionStatement> = [];
    const polls: Array<Node> = [];
    const names: Array<Node> = [];
    const exits: Array<Node> = [];
    const calls: Array<ESTree.CallExpression> = [];
    const loops: Array<Loop> = [];
    const tests: Array<{ readonly test: Node; readonly whole: Node }> = [];
    const tries: Array<ESTree.TryStatement> = [];

    function changesWithin(name: Node, outer: Node): boolean {
      const variable = variableOf(context, name);
      const isDeclaredByLoop = variable?.defs.some(({ node }) => isWithin(node, outer)) === true;

      return (
        isDeclaredByLoop ||
        valuesOf(context, name).some((value) => isWithin(value, outer)) ||
        (variable?.references ?? []).some(
          ({ identifier }) =>
            isWithin(identifier, outer) && identifier.parent?.type === "UpdateExpression",
        )
      );
    }

    function repeatsSameCall(call: ESTree.CallExpression, loop: Node): boolean {
      return names
        .filter((name) => isWithin(name, call))
        .every((name) => !changesWithin(name, loop) || isWithin(definitionOf(name) ?? loop, call));
    }

    function definitionOf(name: Node): Node | null {
      return variableOf(context, name)?.defs[0]?.name ?? null;
    }

    function decidesOn(result: Node, test: Node): boolean {
      const { parent } = result;
      const target = parent?.type === "AssignmentExpression" ? parent.left : null;
      const declared = parent?.type === "VariableDeclarator" ? parent.id : target;

      if (declared === null) return isWithin(result, test);

      const given = names.filter((name) => isWithin(name, declared));

      return names.some(
        (name) =>
          isWithin(name, test) &&
          given.some((each) => variableOf(context, each) === variableOf(context, name)),
      );
    }

    function endsOn(result: Node, loop: Node): boolean {
      if ("test" in loop && loop.test !== null && decidesOn(result, loop.test)) return true;

      return tests.some(
        ({ test, whole }) =>
          isWithin(whole, loop) &&
          functionAround(whole) === functionAround(result) &&
          (whole.type !== "IfStatement" || exits.some((exit) => isWithin(exit, whole))) &&
          decidesOn(result, test),
      );
    }

    function isTriedAgain(awaited: ESTree.AwaitExpression, loop: Loop): boolean {
      const { argument } = awaited;

      return (
        argument.type === "CallExpression" &&
        !DRAINS.test(context.sourceCode.getText(argument)) &&
        isWithin(argument, loop.body) &&
        functionAround(argument) === functionAround(loop) &&
        repeatsSameCall(argument, loop) &&
        (endsOn(awaited, loop) || isTriedWithin(awaited, loop))
      );
    }

    function isTriedWithin(awaited: Node, loop: Node): boolean {
      return ancestorsOf(awaited).some(
        (each) =>
          each.type === "TryStatement" &&
          each.handler !== null &&
          isWithin(each, loop) &&
          isWithin(awaited, each.block) &&
          exits.some((exit) => isWithin(exit, each.block)),
      );
    }

    function checkRetry(loop: Loop): void {
      if (nodeReaches(context, loop.body, PAUSES)) return;

      const again = awaits.find((each) => isTriedAgain(each, loop));

      if (again !== undefined) context.report({ node: again, messageId: "retry" });
    }

    function checkRecursion(call: ESTree.CallExpression): void {
      const around = functionAround(call);

      if (around === null || !isFunction(around) || call.callee.type !== "Identifier") return;

      const name = namedBy(around);

      if (name === null || variableOf(context, call.callee) !== variableOf(context, name)) return;

      const counted = call.arguments.find((each) => isStepped(each, around));

      if (counted === undefined || nodeReaches(context, around, PAUSES)) return;

      const changed = call.arguments.flatMap((each) =>
        names.filter((used) => isWithin(used, each) && nameOf(each) === null),
      );

      const isCounted = exits.some(
        (exit) =>
          exit.type === "ReturnStatement" &&
          exit.argument !== null &&
          functionAround(exit) === around &&
          changed.some(
            (each) => variableOf(context, each) === variableOf(context, exit.argument ?? exit),
          ),
      );

      if (isCounted) return;

      const again = awaits.find(
        (awaited) =>
          awaited.argument.type === "CallExpression" &&
          awaited.argument !== call &&
          functionAround(awaited) === around &&
          (endsOn(awaited, around) || isTriedWithin(awaited, around)) &&
          !names.some((used) => isWithin(used, awaited.argument) && dependsOn(used, changed)),
      );

      if (again !== undefined) context.report({ node: again, messageId: "retry" });
    }

    function dependsOn(name: Node, changed: ReadonlyArray<Node>): boolean {
      const init = initOf(context, name);

      return changed.some(
        (each) =>
          variableOf(context, each) === variableOf(context, name) ||
          (init !== null &&
            names.some(
              (used) =>
                isWithin(used, init) && variableOf(context, used) === variableOf(context, each),
            )),
      );
    }

    function isStepped(argument: Node, around: Node): boolean {
      return (
        argument.type === "BinaryExpression" &&
        /^[+-]$/u.test(argument.operator) &&
        argument.right.type === "Literal" &&
        variableOf(context, argument.left)?.defs[0]?.node === around
      );
    }

    function checkSecondTry(handler: Node, first: Node): void {
      const { sourceCode } = context;

      if (nodeReaches(context, handler, PAUSES)) return;

      const again = calls.find(
        (each) =>
          isWithin(each, handler) &&
          calls.some(
            (tried) =>
              isWithin(tried, first) &&
              isAwaited(tried) &&
              sourceCode.getText(tried) === sourceCode.getText(each),
          ),
      );

      if (again !== undefined) context.report({ node: again, messageId: "retry" });
    }

    function checkRepeatedStep(awaited: ESTree.AwaitExpression): void {
      const { sourceCode } = context;

      const step = tests.find(
        ({ test, whole }) =>
          whole.type === "IfStatement" && isWithin(awaited, whole) && !isWithin(awaited, test),
      );

      if (step === undefined || awaited.argument.type !== "CallExpression") return;

      const isRepeat = awaits.some(
        (first) =>
          first.range[1] <= step.whole.range[0] &&
          functionAround(first) === functionAround(awaited) &&
          sourceCode.getText(first.argument) === sourceCode.getText(awaited.argument) &&
          decidesOn(first, step.test),
      );

      if (isRepeat && !nodeReaches(context, step.whole, PAUSES)) {
        context.report({ node: awaited, messageId: "retry" });
      }
    }

    function isAwaited(call: Node): boolean {
      return /^(?:AwaitExpression|ReturnStatement|MemberExpression)$/u.test(
        call.parent?.type ?? "",
      );
    }

    function isShortList(list: Node | null): boolean {
      const items = list === null ? null : resolved(context, list);

      return (
        items?.type === "ArrayExpression" &&
        items.elements.length <= JOB_SLOTS &&
        items.elements.every((each) => each !== null && each.type !== "SpreadElement")
      );
    }

    function isWaitedForLater(batch: Node): boolean {
      const statement = statementOf(batch);
      const [declared] = statement.type === "VariableDeclaration" ? statement.declarations : [];
      const used = names.filter((name) => declared !== undefined && isWithin(name, declared.id));

      return siblingsOf(statement).list.some(
        (later) =>
          later.range[0] > statement.range[1] &&
          (used.length === 0 ||
            used.some((name) => readsOf(context, name).some((read) => isWithin(read, later)))) &&
          nodeReaches(context, later, WAITS_FOR_JOB),
      );
    }

    function pushedIn(list: Node): ReadonlyArray<Node> {
      return readsOf(context, list).flatMap((read) => {
        const push = read.parent?.parent;

        return push?.type === "CallExpression" &&
          methodOf(push) === "push" &&
          ancestorsOf(push).some((each) => LOOPS.has(each.type))
          ? push.arguments
          : [];
      });
    }

    function stepsOf(started: Node): ReadonlyArray<Node> {
      const all = resolved(context, started);
      const method = methodOf(all);

      if (all.type !== "CallExpression") return pushedIn(started);

      const isMapped = method === "map" && !isShortList(receiverOf(all));

      if (!isMapped && method !== "from") return [];

      const step = all.arguments.findLast(
        (argument) => isFunction(argument) || argument.type === "Identifier",
      );

      if (step === undefined) return [];

      const body = resolved(context, step);

      return [isFunction(body) ? body : step];
    }

    function pausesIn(loop: Loop): boolean {
      return awaits.some(
        (each) =>
          isWithin(each, loop.body) &&
          functionAround(each) === functionAround(loop) &&
          PAUSES.test(context.sourceCode.getText(each)),
      );
    }

    function checkBatch(node: ESTree.CallExpression): void {
      const [started] = node.arguments;

      if (started === undefined) return;

      const isTogether = stepsOf(started).some(
        (step) =>
          nodeReaches(context, step, WAITS_FOR_JOB) ||
          (nodeReaches(context, step, SAVES) && isWaitedForLater(node)),
      );

      if (isTogether) context.report({ node, messageId: "together" });
    }

    return {
      before() {
        awaits.length = 0;
        statements.length = 0;
        polls.length = 0;
        names.length = 0;
        exits.length = 0;
        calls.length = 0;
        loops.length = 0;
        tests.length = 0;
        tries.length = 0;
      },
      IfStatement(node) {
        tests.push({ test: node.test, whole: node });
      },
      ConditionalExpression(node) {
        tests.push({ test: node.test, whole: node });
      },
      ForOfStatement(node) {
        loops.push(node);
      },
      TryStatement(node) {
        tries.push(node);
      },
      Identifier(node) {
        names.push(node);
      },
      ReturnStatement(node) {
        exits.push(node);
      },
      BreakStatement(node) {
        exits.push(node);
      },
      AwaitExpression(node) {
        awaits.push(node);
      },
      ExpressionStatement(node) {
        statements.push(node);
      },
      ForStatement(node) {
        loops.push(node);
      },
      WhileStatement(node) {
        loops.push(node);
      },
      DoWhileStatement(node) {
        loops.push(node);
      },
      CallExpression(node) {
        const name = calledName(node) ?? "";

        calls.push(node);

        if (POLLS.test(name)) {
          const receiver = receiverOf(node);
          const given =
            name === "toPass" && receiver?.type === "CallExpression"
              ? receiver.arguments
              : node.arguments;

          polls.push(
            ...given.filter((argument) => isFunction(argument) || argument.type === "Identifier"),
          );
        }

        if (name === "all" && receiverOf(node)?.type === "Identifier") checkBatch(node);
      },
      "Program:exit"() {
        for (const each of awaits) {
          if (isSleep(context, each.argument)) checkSleep(each);
          else if (SLEEPS.test(calledName(each.argument) ?? "") && isRepeated(context, each)) {
            checkPoll(each);
          }
        }

        for (const each of awaits) checkRepeatedStep(each);

        for (const loop of loops) {
          checkRetry(loop);

          if (loop.type !== "ForOfStatement" && pausesIn(loop)) polls.push(loop.body);
        }

        for (const call of calls) {
          checkRecursion(call);

          const caught = methodOf(call) === "catch" ? call.arguments[0] : undefined;
          const receiver = receiverOf(call);

          if (caught !== undefined && receiver !== null) checkSecondTry(caught, receiver);
        }

        for (const { block, handler } of tries) {
          if (handler !== null) checkSecondTry(handler, block);
        }

        const written = new Set<Node>();

        for (const read of polls) {
          const step = resolved(context, read);
          const within = isFunction(step) || !isFunction(read) ? step : read;

          for (const each of statements) {
            if (isWithin(each, within) && writesUnguarded(context, each)) written.add(each);
          }
        }

        for (const node of written) context.report({ node, messageId: "writes" });
      },
    };
  },
});
