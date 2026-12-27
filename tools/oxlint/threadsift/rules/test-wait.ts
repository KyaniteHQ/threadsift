import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree } from "@oxlint/plugins";

import { nodeReaches } from "../shared/called-source.ts";
import {
  ancestorsOf,
  calledName,
  functionAround,
  initOf,
  isFunction,
  isWithin,
  methodOf,
  receiverOf,
  siblingsOf,
  statementOf,
  unwrapped,
  variableOf,
} from "../shared/test-syntax.ts";

type Node = ESTree.Node;

const LOOPS = new Set(["ForStatement", "ForOfStatement", "WhileStatement", "DoWhileStatement"]);

const PURE_TIMER =
  /^new Promise(?:<\w+>)?\(\(?(\w+)\)? => (?:setTimeout\(\1, [^()]+\)|\{\s*setTimeout\(\1, [^()]+\);\s*\})\)$/u;

const EQUALS = new Set(["equal", "strictEqual", "deepEqual", "deepStrictEqual"]);

const EXPECTS_SAME = new Set(["toBe", "toEqual", "toStrictEqual"]);

const EXPECTS_ABSENT =
  /\bexpect\b[^;]*\.(?:not\.\w+\(|(?:toBeHidden|toBeEmpty|toBeNull|toBeUndefined|toBeFalsy)\(|(?:toHaveCount|toHaveLength)\(0\))/u;

const EMPTY = /^(?:0|""|null|undefined|false|\[\]|\{\}|"\[\]")$/u;

const BOUNDED = /\bPromise\.race\(|\bAbortSignal\b|\bsignal\b/u;

const PAUSES = /\b(?:setTimeout|delay|sleep|pause|runFor|setImmediate)\(/u;

const UNGUARDED_UPDATE = /\bupdate\s+\w+\s+set\b(?![^"'`;]*\bwhere\b[^"'`;]*\bstate\b)/iu;

const WAITS_FOR_JOB = /\b(?:settledItem|settled|until)\(/u;

const SAVES = /["'`]POST["'`]|\.post\(/u;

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

  const named = around.type === "FunctionDeclaration" ? around.id : declaredName(around);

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

function declaredName(around: Node): Node | null {
  return around.parent?.type === "VariableDeclarator" ? around.parent.id : null;
}

function isParameterOf(context: Context, callee: Node, around: Node): boolean {
  const definition = variableOf(context, callee)?.defs[0];

  return definition?.type === "Parameter" && definition.node === around;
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
        "This poll looks at its deadline only between two reads, so a read that never answers hangs the test. Use until (test/library-fixtures.ts), or race the read against the deadline.",
      writes:
        "This update runs again on every poll and does not name the state it expects, so it can change a row that the code under test has just moved on. Name the state in its where clause, or do the write once.",
      together:
        "Items saved together wait behind each other for a job slot, and the wait of the last one runs out under load. Save them one after another with inOrder or pasteInOrder.",
      retry: "All tries of this loop can fall into the same short outage. Pause between them.",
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
      const around = functionAround(node);

      if (around === null || BOUNDED.test(context.sourceCode.getText(around))) return;

      const read = awaits.find(
        ({ argument }) =>
          argument.type === "CallExpression" &&
          functionAround(argument) === around &&
          isParameterOf(context, argument.callee, around),
      );

      if (read !== undefined) context.report({ node: read, messageId: "unbounded" });
    }

    const awaits: Array<ESTree.AwaitExpression> = [];
    const statements: Array<ESTree.ExpressionStatement> = [];
    const polls: Array<Node> = [];

    function checkRetry(loop: ESTree.ForStatement | ESTree.WhileStatement): void {
      const { test, body } = loop;

      if (test === null || PAUSES.test(context.sourceCode.getText(body))) return;

      const again = awaits.find(
        ({ argument, parent }) =>
          argument.type === "CallExpression" &&
          isWithin(argument, body) &&
          argument.arguments.length === 0 &&
          parent.type === "AssignmentExpression" &&
          parent.left.type === "Identifier" &&
          new RegExp(`\\b${parent.left.name}\\b`, "u").test(context.sourceCode.getText(test)),
      );

      if (again !== undefined && !nodeReaches(context, body, PAUSES)) {
        context.report({ node: again, messageId: "retry" });
      }
    }

    return {
      before() {
        awaits.length = 0;
        statements.length = 0;
        polls.length = 0;
      },
      AwaitExpression(node) {
        awaits.push(node);
      },
      ExpressionStatement(node) {
        statements.push(node);
      },
      "ForStatement:exit": checkRetry,
      "WhileStatement:exit": checkRetry,
      CallExpression(node) {
        const name = calledName(node);

        if (name === "poll" || name === "until") {
          const read = node.arguments.find((argument) => isFunction(argument));

          if (read !== undefined) polls.push(read);
        }

        const [mapped] = node.arguments;
        const receiver = receiverOf(node);

        if (
          name === "all" &&
          receiver?.type === "Identifier" &&
          receiver.name === "Promise" &&
          mapped?.type === "CallExpression" &&
          (methodOf(mapped) === "map" || methodOf(mapped) === "from")
        ) {
          const each = mapped.arguments.find((argument) => isFunction(argument));

          if (
            each !== undefined &&
            nodeReaches(context, each, WAITS_FOR_JOB) &&
            nodeReaches(context, each, SAVES)
          ) {
            context.report({ node, messageId: "together" });
          }
        }
      },
      "Program:exit"() {
        for (const each of awaits) if (isSleep(context, each.argument)) checkSleep(each);

        for (const read of polls) {
          for (const each of statements) {
            if (isWithin(each, read) && nodeReaches(context, each, UNGUARDED_UPDATE)) {
              context.report({ node: each, messageId: "writes" });
            }
          }
        }
      },
    };
  },
});
