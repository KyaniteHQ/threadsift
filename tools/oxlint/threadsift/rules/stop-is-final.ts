import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree, Variable } from "@oxlint/plugins";

import {
  ancestorsOf,
  functionAround,
  isWithin,
  methodOf,
  nameOf,
  variableOf,
} from "../shared/test-syntax.ts";

type Node = ESTree.Node;

type Slot = Variable | string;

const ENDS = /^(?:stop|close|dispose|shutdown|destroy|end|terminate|asyncDispose)(?:[A-Z]\w*)?$/u;

const STARTS = /^(?:constructor|start|restart|resume|open|connect|listen|init|initialize)$/u;

interface Write {
  readonly node: Node;
  readonly slot: Slot;
  readonly isEmpty: boolean;
  readonly isLazy: boolean;
}

interface Read {
  readonly node: Node;
  readonly slot: Slot;
}

interface Call {
  readonly node: Node;
  readonly name: string;
}

interface Test {
  readonly test: Node;
  readonly whole: Node;
}

interface Creation {
  readonly around: Node | null;
  readonly site: Node;
}

const LEAVES = new Set([
  "ReturnStatement",
  "ThrowStatement",
  "ContinueStatement",
  "BreakStatement",
]);

function leaves(statement: Node | null): boolean {
  if (statement === null) return false;

  if (statement.type !== "BlockStatement") return LEAVES.has(statement.type);

  return leaves(statement.body.at(-1) ?? null);
}

function branchesOf(whole: Node): ReadonlyArray<Node> {
  if (whole.type === "IfStatement" || whole.type === "ConditionalExpression") {
    return whole.alternate === null ? [whole.consequent] : [whole.consequent, whole.alternate];
  }

  if (whole.type === "LogicalExpression") return [whole.right];

  return whole.type === "SwitchStatement" ? whole.cases : [];
}

function guards({ whole }: Test, site: Node): boolean {
  if (branchesOf(whole).some((branch) => isWithin(site, branch))) return true;

  return (
    whole.type === "IfStatement" &&
    whole.range[1] <= site.range[0] &&
    isWithin(site, whole.parent) &&
    (leaves(whole.consequent) || leaves(whole.alternate))
  );
}

function keyName(key: Node): string | null {
  return key.type === "PrivateIdentifier" ? `#${key.name}` : nameOf(key);
}

function functionName(node: Node): string | null {
  if (node.type === "FunctionDeclaration") return node.id?.name ?? null;

  const { parent } = node;

  if (parent?.type === "VariableDeclarator") return nameOf(parent.id);

  if (parent?.type === "AssignmentExpression") {
    return parent.left.type === "MemberExpression" ? keyName(parent.left.property) : null;
  }

  return parent?.type === "Property" ||
    parent?.type === "MethodDefinition" ||
    parent?.type === "PropertyDefinition"
    ? keyName(parent.key)
    : null;
}

function namesAround(node: Node): ReadonlyArray<string> {
  return ancestorsOf(node).flatMap((each) => {
    const name = functionName(each);

    return name === null ||
      (each.type !== "FunctionDeclaration" &&
        each.type !== "FunctionExpression" &&
        each.type !== "ArrowFunctionExpression")
      ? []
      : [name];
  });
}

function slotOf(context: Context, node: Node): Slot | null {
  if (node.type === "MemberExpression" && node.object.type === "ThisExpression") {
    const name = keyName(node.property);
    const owner = ancestorsOf(node).find((each) => each.type === "ClassBody");

    return name === null || owner === undefined ? null : `${String(owner.range[0])}.${name}`;
  }

  const variable = variableOf(context, node);
  const declaration = variable?.defs[0]?.parent;

  return declaration?.type === "VariableDeclaration" && declaration.kind === "let"
    ? variable
    : null;
}

function isEmpty(node: Node): boolean {
  return (
    (node.type === "Literal" && node.value === null) ||
    (node.type === "Identifier" && node.name === "undefined")
  );
}

function isStopping(node: Node, helpers: ReadonlySet<string>): boolean {
  return namesAround(node).some((name) => ENDS.test(name) || helpers.has(name));
}

function isNext(around: Node | null): boolean {
  const name = around === null ? null : functionName(around);

  return name === null || (!STARTS.test(name) && !ENDS.test(name));
}

function isAskedBy(context: Context, signal: string, condition: Node): boolean {
  const name = signal.replaceAll(/[.$]/gu, String.raw`\$&`);

  return new RegExp(String.raw`${name}(?:\.signal)?\.(?:aborted\b|throwIfAborted\()`, "u").test(
    context.sourceCode.getText(condition),
  );
}

function isThrownBy(context: Context, signal: string, statement: Node, site: Node): boolean {
  return (
    statement.type === "ExpressionStatement" &&
    statement.range[1] <= site.range[0] &&
    isWithin(site, statement.parent) &&
    isAskedBy(context, signal, statement) &&
    context.sourceCode.getText(statement).includes("throwIfAborted(")
  );
}

export const stopIsFinalRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Refuse a stop or close that leaves a lazily made thing looking as if it was never made, so the next use makes it again.",
    },
    messages: {
      restarts:
        "After this, the next use finds nothing and makes it again, so a stopped part runs anew and nothing ends it. Keep a value that says stopped, as a member of a union, and refuse the next use.",
    },
  },
  createOnce(context) {
    const writes: Array<Write> = [];
    const reads: Array<Read> = [];
    const tests: Array<Test> = [];
    const calls: Array<Call> = [];
    const steps: Array<Node> = [];
    const aborts: Array<ESTree.CallExpression> = [];

    function read(node: Node): void {
      const slot = slotOf(context, node);

      if (slot !== null) reads.push({ node, slot });
    }

    function stoppers(): ReadonlySet<string> {
      const found = new Set<string>();
      let size = -1;

      while (size < found.size) {
        size = found.size;

        for (const { node, name } of calls) {
          if (namesAround(node).some((each) => ENDS.test(each) || found.has(each))) found.add(name);
        }
      }

      return found;
    }

    function testsOf(around: Node | null, slot: Slot): ReadonlyArray<Test> {
      return tests.filter(
        ({ test }) =>
          functionAround(test) === around &&
          reads.some((each) => each.slot === slot && isWithin(each.node, test)),
      );
    }

    function makers(around: Node | null, slot: Slot): ReadonlyArray<Node> {
      const own = writes.filter((write) => write.slot === slot && !write.isEmpty);
      const here = own.flatMap((write) =>
        functionAround(write.node) === around ? [write.node] : [],
      );
      const through = calls.flatMap((call) =>
        functionAround(call.node) === around &&
        own.some((write) => namesAround(write.node).includes(call.name))
          ? [call.node]
          : [],
      );

      return [...here, ...through];
    }

    function creations(slot: Slot): ReadonlyArray<Creation> {
      const lazy = writes.flatMap((write) =>
        write.slot === slot && write.isLazy
          ? [{ around: functionAround(write.node), site: write.node }]
          : [],
      );
      const tested = reads.flatMap((each) => {
        const around = functionAround(each.node);
        const isAsked = each.slot === slot && tests.some(({ test }) => isWithin(each.node, test));

        return isAsked ? makers(around, slot).map((site) => ({ around, site })) : [];
      });

      return [...lazy, ...tested].filter(({ around }) => isNext(around));
    }

    function asksFirst(
      { around, site }: Creation,
      slot: Slot,
      helpers: ReadonlySet<string>,
    ): boolean {
      const stopped = writes.flatMap((write) =>
        write.slot !== slot && isStopping(write.node, helpers) ? [write.slot] : [],
      );

      return stopped.some((each) => testsOf(around, each).some((test) => guards(test, site)));
    }

    function asksSignal({ around, site }: Creation, helpers: ReadonlySet<string>): boolean {
      const signals = aborts.flatMap((abort) =>
        abort.callee.type === "MemberExpression" && isStopping(abort, helpers)
          ? [context.sourceCode.getText(abort.callee.object)]
          : [],
      );

      return signals.some(
        (signal) =>
          tests.some(
            (test) =>
              functionAround(test.test) === around &&
              isAskedBy(context, signal, test.test) &&
              guards(test, site),
          ) ||
          steps.some(
            (step) => functionAround(step) === around && isThrownBy(context, signal, step, site),
          ),
      );
    }

    return {
      before() {
        writes.length = 0;
        reads.length = 0;
        tests.length = 0;
        calls.length = 0;
        steps.length = 0;
        aborts.length = 0;
      },
      AssignmentExpression(node) {
        const slot = slotOf(context, node.left);

        if (slot === null) return;

        const isLazy = node.operator === "??=" || node.operator === "||=";

        writes.push({ node, slot, isEmpty: node.operator === "=" && isEmpty(node.right), isLazy });
      },
      UnaryExpression(node) {
        const slot = node.operator === "delete" ? slotOf(context, node.argument) : null;

        if (slot !== null) writes.push({ node, slot, isEmpty: true, isLazy: false });
      },
      MemberExpression(node) {
        if (node.object.type === "ThisExpression") read(node);
      },
      Identifier(node) {
        if (node.parent.type !== "AssignmentExpression" || node.parent.left !== node) read(node);
      },
      IfStatement(node) {
        tests.push({ test: node.test, whole: node });
      },
      ConditionalExpression(node) {
        tests.push({ test: node.test, whole: node });
      },
      LogicalExpression(node) {
        tests.push({ test: node.left, whole: node });
      },
      SwitchStatement(node) {
        tests.push({ test: node.discriminant, whole: node });
      },
      ExpressionStatement(node) {
        steps.push(node);
      },
      CallExpression(node) {
        const { callee } = node;

        if (methodOf(node) === "abort") aborts.push(node);

        const name =
          callee.type === "Identifier"
            ? callee.name
            : callee.type === "MemberExpression" && callee.object.type === "ThisExpression"
              ? keyName(callee.property)
              : null;

        if (name !== null) calls.push({ node, name });
      },
      "Program:exit"() {
        const helpers = stoppers();

        for (const { node, slot, isEmpty: clears } of writes) {
          if (!clears || !isStopping(node, helpers)) continue;

          const isRemade = creations(slot).some(
            (made) => !asksFirst(made, slot, helpers) && !asksSignal(made, helpers),
          );

          if (isRemade) {
            context.report({ node, messageId: "restarts" });
          }
        }
      },
    };
  },
});
