import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree, Variable } from "@oxlint/plugins";

import {
  ancestorsOf,
  functionAround,
  isWithin,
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
    const tests: Array<Node> = [];
    const calls: Array<Call> = [];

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

    function isStopping(node: Node, helpers: ReadonlySet<string>): boolean {
      return namesAround(node).some((name) => ENDS.test(name) || helpers.has(name));
    }

    function testsOf(around: Node | null): ReadonlyArray<Read> {
      return reads.filter(
        (each) =>
          functionAround(each.node) === around && tests.some((test) => isWithin(each.node, test)),
      );
    }

    function makes(around: Node | null, slot: Slot): boolean {
      const own = writes.filter((write) => write.slot === slot && !write.isEmpty);
      const called = calls.filter((call) => functionAround(call.node) === around);

      return own.some(
        (write) =>
          functionAround(write.node) === around ||
          called.some((call) => namesAround(write.node).includes(call.name)),
      );
    }

    function isNext(around: Node | null): boolean {
      const name = around === null ? null : functionName(around);

      return name === null || (!STARTS.test(name) && !ENDS.test(name));
    }

    function creators(slot: Slot): ReadonlyArray<Node | null> {
      const lazy = writes.flatMap((write) =>
        write.slot === slot && write.isLazy ? [functionAround(write.node)] : [],
      );
      const tested = reads.flatMap((each) => {
        const around = functionAround(each.node);
        const isAsked = each.slot === slot && tests.some((test) => isWithin(each.node, test));

        return isAsked && makes(around, slot) ? [around] : [];
      });

      return [...lazy, ...tested].filter((around) => isNext(around));
    }

    function asksFirst(around: Node | null, slot: Slot, helpers: ReadonlySet<string>): boolean {
      return testsOf(around).some(
        (each) =>
          each.slot !== slot &&
          writes.some((write) => write.slot === each.slot && isStopping(write.node, helpers)),
      );
    }

    return {
      before() {
        writes.length = 0;
        reads.length = 0;
        tests.length = 0;
        calls.length = 0;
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
        tests.push(node.test);
      },
      ConditionalExpression(node) {
        tests.push(node.test);
      },
      LogicalExpression(node) {
        tests.push(node.left);
      },
      CallExpression(node) {
        const { callee } = node;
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

          const made = creators(slot);

          if (made.some((around) => !asksFirst(around, slot, helpers))) {
            context.report({ node, messageId: "restarts" });
          }
        }
      },
    };
  },
});
