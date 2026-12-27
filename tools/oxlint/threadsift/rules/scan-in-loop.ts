import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree } from "@oxlint/plugins";

import { resolved } from "../shared/bindings.ts";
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

function isValue(node: Node): boolean {
  return node.type !== "Literal" && !(node.type === "Identifier" && node.name === "undefined");
}

function comparesTwoValues(node: Node): boolean {
  return (
    node.type === "BinaryExpression" &&
    ["===", "!=="].includes(node.operator) &&
    isValue(node.left) &&
    isValue(node.right)
  );
}

function isSearch(context: Context, method: string, test: Node): boolean {
  return SEARCHES.has(method) && someWithin(resolved(context, test), comparesTwoValues);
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
    const check = (node: Node, searched: Node) => {
      const loop = loopAround(node);
      const name = rootOf(searched);

      if (loop === null || name === null || declares(loop.body, name)) return;

      if (!isFixed(searched) && !isFixed(loop.walked)) {
        context.report({ node, messageId: "scan", data: { name } });
      }
    };

    return {
      CallExpression(call) {
        const { callee } = call;
        const [test] = call.arguments;

        if (callee.type !== "MemberExpression" || test === undefined) return;

        if (isSearch(context, propertyOf(callee) ?? "", test)) check(call, callee.object);
      },
      ForOfStatement(loop) {
        if (
          someWithin(
            loop.body,
            (inner) => inner.type === "IfStatement" && comparesTwoValues(inner.test),
          )
        ) {
          check(loop, loop.right);
        }
      },
    };
  },
});
