import { defineRule } from "@oxlint/plugins";
import type { ESTree } from "@oxlint/plugins";

import { enclosing, FUNCTIONS, namesWithin, propertyOf, someWithin } from "../shared/tree.ts";

type Node = ESTree.Node;

const SEARCHES: ReadonlySet<string> = new Set([
  "every",
  "filter",
  "find",
  "findIndex",
  "findLast",
  "findLastIndex",
  "some",
]);

const WALKS: ReadonlySet<string> = new Set([
  "every",
  "filter",
  "find",
  "flatMap",
  "forEach",
  "map",
  "reduce",
  "some",
]);

const LOOPS: ReadonlySet<string> = new Set([
  "DoWhileStatement",
  "ForInStatement",
  "ForOfStatement",
  "ForStatement",
  "WhileStatement",
]);

const STEPS: ReadonlySet<string> = new Set([...LOOPS, ...FUNCTIONS]);

const CONSTANT = /^[A-Z][\dA-Z_]*$/u;

function rootOf(node: Node): string | null {
  if (node.type === "Identifier") return node.name;

  if (node.type === "CallExpression") return rootOf(node.callee);

  return node.type === "MemberExpression" ? rootOf(node.object) : null;
}

function walkedBy(callable: Node): Node | null {
  const { parent } = callable;

  return parent?.type === "CallExpression" &&
    parent.arguments.some((argument) => argument === callable) &&
    parent.callee.type === "MemberExpression" &&
    WALKS.has(propertyOf(parent.callee) ?? "")
    ? parent.callee.object
    : null;
}

interface Loop {
  readonly body: Node;
  readonly walked: Node | null;
}

function loopAround(node: Node): Loop | null {
  const step = enclosing(node, STEPS);

  if (step === null) return null;

  if (FUNCTIONS.has(step.type)) {
    const walked = walkedBy(step);

    return walked === null ? null : { body: step, walked };
  }

  return { body: step, walked: step.type === "ForOfStatement" ? step.right : null };
}

function declares(scope: Node, name: string): boolean {
  return someWithin(
    scope,
    (inner) =>
      (inner.type === "VariableDeclarator" && namesWithin(inner.id, name)) ||
      ("params" in inner && inner.params.some((parameter) => namesWithin(parameter, name))),
  );
}

function isFixed(node: Node | null): boolean {
  const root = node === null ? null : rootOf(node);

  return root !== null && CONSTANT.test(root);
}

function comparesTwoValues(node: Node): boolean {
  return (
    node.type === "BinaryExpression" &&
    node.operator === "===" &&
    node.left.type !== "Literal" &&
    node.right.type !== "Literal"
  );
}

export const scanInLoopRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description: "Refuse a search through one list for each element of another.",
    },
    messages: {
      scan: "This searches the whole of {{name}} again for each element of the loop, so the work grows with the product of both lengths. Put {{name}} into a Map or a Set before the loop.",
    },
  },
  createOnce(context) {
    return {
      CallExpression(call) {
        const { callee } = call;

        if (callee.type !== "MemberExpression" || !SEARCHES.has(propertyOf(callee) ?? "")) return;

        const [test] = call.arguments;

        if (test === undefined || !someWithin(test, comparesTwoValues)) return;

        const loop = loopAround(call);
        const name = rootOf(callee.object);

        if (loop === null || name === null || declares(loop.body, name)) return;

        if (!isFixed(callee.object) && !isFixed(loop.walked)) {
          context.report({ node: call, messageId: "scan", data: { name } });
        }
      },
    };
  },
});
