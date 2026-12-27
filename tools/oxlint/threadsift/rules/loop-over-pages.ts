import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree } from "@oxlint/plugins";

import { isParameter } from "../shared/bindings.ts";
import {
  calledMethod,
  childrenOf,
  enclosing,
  FUNCTIONS,
  propertyOf,
  someWithin,
} from "../shared/tree.ts";

type Node = ESTree.Node;
type Callable = ESTree.Function | ESTree.ArrowFunctionExpression;

function isCallable(node: Node | null): node is Callable {
  return node !== null && FUNCTIONS.has(node.type);
}

function nameOf(callable: Callable): string | null {
  if ("id" in callable && callable.id !== null) return callable.id.name;

  const { parent } = callable;

  if (parent.type === "VariableDeclarator") {
    return parent.id.type === "Identifier" ? parent.id.name : null;
  }

  return parent.type === "MethodDefinition" && parent.key.type === "Identifier"
    ? parent.key.name
    : null;
}

function calledName(call: ESTree.CallExpression): string | null {
  if (call.callee.type === "Identifier") return call.callee.name;

  return call.callee.type === "MemberExpression" && call.callee.object.type === "ThisExpression"
    ? propertyOf(call.callee)
    : null;
}

function callerOfItself(call: ESTree.CallExpression): Callable | null {
  const name = calledName(call);

  if (name === null) return null;

  for (
    let scope = enclosing(call, FUNCTIONS);
    scope !== null;
    scope = enclosing(scope, FUNCTIONS)
  ) {
    if (isCallable(scope) && nameOf(scope) === name) return scope;
  }

  return null;
}

const LOOPS: ReadonlySet<string> = new Set([
  ...FUNCTIONS,
  "ForStatement",
  "ForOfStatement",
  "ForInStatement",
  "WhileStatement",
  "DoWhileStatement",
]);

function isLastPage(call: ESTree.CallExpression, self: Callable): boolean {
  return (
    call.parent.type === "YieldExpression" &&
    call.parent.delegate &&
    enclosing(call, LOOPS) === self
  );
}

function restNamesOf(self: Callable): ReadonlySet<string> {
  const names = new Set<string>();

  const collect = (node: Node): boolean => {
    if (node.type === "ArrayPattern") {
      const last = node.elements.at(-1);

      if (last?.type === "RestElement" && last.argument.type === "Identifier") {
        names.add(last.argument.name);
      }
    }

    return false;
  };

  someWithin(self, collect);

  return names;
}

function takesRest(call: ESTree.CallExpression, self: Callable): boolean {
  const rest = restNamesOf(self);

  return call.arguments.some(
    (passed) =>
      (passed.type === "Identifier" && rest.has(passed.name)) || calledMethod(passed) === "slice",
  );
}

function isOnlySelfCall(call: ESTree.CallExpression, self: Callable): boolean {
  const name = calledName(call);

  return (
    enclosing(call, LOOPS) === self &&
    !someWithin(
      self,
      (inner) => inner !== call && inner.type === "CallExpression" && calledName(inner) === name,
    )
  );
}

function resultOf(call: ESTree.CallExpression): Node {
  return call.parent.type === "AwaitExpression" ? call.parent : call;
}

function spreadsResult(call: ESTree.CallExpression, self: Callable): boolean {
  const result = resultOf(call);
  const { parent } = result;

  if (parent === null) return false;

  if (parent.type === "SpreadElement" || calledMethod(parent) === "concat") return true;

  if (parent.type !== "VariableDeclarator" || parent.id.type !== "Identifier") return false;

  const { name } = parent.id;

  return someWithin(
    self,
    (inner) =>
      inner.type === "SpreadElement" &&
      childrenOf(inner).some((child) => child.type === "Identifier" && child.name === name),
  );
}

function copiesFound(context: Context, call: ESTree.CallExpression): boolean {
  return call.arguments.some(
    (passed) =>
      (passed.type === "ArrayExpression" &&
        passed.elements.some(
          (each) => each?.type === "SpreadElement" && isParameter(context, each.argument),
        )) ||
      (passed.type === "CallExpression" &&
        passed.callee.type === "MemberExpression" &&
        propertyOf(passed.callee) === "concat" &&
        isParameter(context, passed.callee.object)),
  );
}

export const loopOverPagesRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Refuse a function that calls itself once per page, or once per list element and copies the results together.",
    },
    messages: {
      page: "Each page adds a nesting level that every later value passes through, so many pages end in a stack overflow. Read the pages in a loop: do { ... } while (cursor !== null).",
      element:
        "Each call copies the results of all later ones, so the work grows with the square of their number. Go through the list or the pages in a loop that pushes into one array.",
    },
  },
  createOnce(context) {
    return {
      CallExpression(call) {
        const self = callerOfItself(call);

        if (self === null) return;

        if (isLastPage(call, self)) context.report({ node: call, messageId: "page" });
        else if (
          (isOnlySelfCall(call, self) &&
            (spreadsResult(call, self) || copiesFound(context, call))) ||
          (takesRest(call, self) && spreadsResult(call, self))
        ) {
          context.report({ node: call, messageId: "element" });
        }
      },
    };
  },
});
