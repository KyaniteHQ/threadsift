import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree } from "@oxlint/plugins";

import { definitionOf, isParameter } from "../shared/bindings.ts";
import {
  calledMethod,
  childrenOf,
  enclosing,
  FUNCTIONS,
  keyOf,
  LOOPS,
  propertyOf,
  someWithin,
} from "../shared/tree.ts";

type Node = ESTree.Node;
type Callable = ESTree.Function | ESTree.ArrowFunctionExpression;

const STEPS: ReadonlySet<string> = new Set([...LOOPS, ...FUNCTIONS]);

const COPIES: ReadonlySet<string> = new Set(["concat", "toSpliced", "with"]);

const PLACES = /after|continuation|cursor|last|next|offset|page|since|token/iu;

const MAX_STEPS = 6;

function isCallable(node: Node | null): node is Callable {
  return node !== null && FUNCTIONS.has(node.type);
}

function nameOf(callable: Callable): string | null {
  if ("id" in callable && callable.id !== null) return callable.id.name;

  const { parent } = callable;

  if (parent.type === "VariableDeclarator") {
    return parent.id.type === "Identifier" ? parent.id.name : null;
  }

  return (parent.type === "MethodDefinition" || parent.type === "PropertyDefinition") &&
    parent.key.type === "Identifier"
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

function isContinuation(step: Node): boolean {
  return calledMethod(step.parent ?? step) === "then";
}

function isInSelf(call: Node, self: Callable): boolean {
  let step = enclosing(call, STEPS);

  while (step !== null && step !== self && isContinuation(step)) step = enclosing(step, STEPS);

  return step === self;
}

function restNamesOf(self: Node): ReadonlySet<string> {
  const names = new Set<string>();

  someWithin(self, (node) => {
    const last = node.type === "ArrayPattern" ? node.elements.at(-1) : null;

    if (last?.type === "RestElement" && last.argument.type === "Identifier") {
      names.add(last.argument.name);
    }

    return false;
  });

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
    isInSelf(call, self) &&
    !someWithin(
      self,
      (inner) => inner !== call && inner.type === "CallExpression" && calledName(inner) === name,
    )
  );
}

function spreadsResult(call: ESTree.CallExpression, self: Callable): boolean {
  const result = call.parent.type === "AwaitExpression" ? call.parent : call;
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

function isCopyOf(node: Node, isList: (list: Node) => boolean): boolean {
  if (node.type === "ConditionalExpression") {
    return isCopyOf(node.consequent, isList) || isCopyOf(node.alternate, isList);
  }

  if (node.type === "ArrayExpression") {
    return node.elements.some((each) => each?.type === "SpreadElement" && isList(each.argument));
  }

  if (node.type === "ObjectExpression") {
    return (
      node.properties.some((each) => each.type === "Property" && each.computed) &&
      node.properties.some((each) => each.type === "SpreadElement" && isList(each.argument))
    );
  }

  if (node.type !== "CallExpression" || node.callee.type !== "MemberExpression") return false;

  const method = propertyOf(node.callee) ?? "";
  const [from] = node.arguments;

  return (
    (COPIES.has(method) || (method === "slice" && from?.type === "Literal")) &&
    isList(node.callee.object)
  );
}

function copiesFound(context: Context, call: ESTree.CallExpression): boolean {
  return call.arguments.some((passed) => isCopyOf(passed, (list) => isParameter(context, list)));
}

function comesFromAnswer(context: Context, value: Node, steps = 0): boolean {
  return (
    steps < MAX_STEPS &&
    someWithin(value, (inner) => {
      if (inner.type === "AwaitExpression") return true;

      if (inner.type !== "Identifier") return false;

      const declared = definitionOf(context, inner);

      if (declared?.type === "Parameter") return isContinuation(declared.node);

      return (
        declared?.node.type === "VariableDeclarator" &&
        declared.node.init !== null &&
        comesFromAnswer(context, declared.node.init, steps + 1)
      );
    })
  );
}

function parameterName(parameter: Node | undefined): string | null {
  if (parameter?.type === "AssignmentPattern") return parameterName(parameter.left);

  return parameter?.type === "Identifier" ? parameter.name : null;
}

function isPlace(context: Context, name: string | null, value: Node): boolean {
  const isNextNumber = value.type === "BinaryExpression" && value.operator === "+";

  return name !== null && PLACES.test(name) && (isNextNumber || comesFromAnswer(context, value));
}

function followsPages(context: Context, call: ESTree.CallExpression, self: Callable): boolean {
  if (call.parent.type === "YieldExpression" && call.parent.delegate) {
    return enclosing(call, STEPS) === self;
  }

  if (!isOnlySelfCall(call, self)) return false;

  return call.arguments.some((passed, at) => {
    if (passed.type === "ObjectExpression") {
      return passed.properties.some(
        (each) => each.type === "Property" && isPlace(context, keyOf(each), each.value),
      );
    }

    return (
      isPlace(context, propertyOf(passed), passed) ||
      isPlace(context, parameterName(self.params[at]), passed)
    );
  });
}

function startsOutside(context: Context, name: Node, loop: Node): boolean {
  if (name.type !== "Identifier") return name.type === "MemberExpression";

  const declared = definitionOf(context, name)?.node;

  return (
    declared !== undefined &&
    !(loop.range[0] <= declared.range[0] && declared.range[1] <= loop.range[1])
  );
}

function growsByCopy(context: Context, { left, right }: ESTree.AssignmentExpression): boolean {
  const loop = enclosing(left, STEPS);

  if (loop === null || !LOOPS.has(loop.type) || !startsOutside(context, left, loop)) return false;

  const target = context.sourceCode.getText(left);
  const rest = restNamesOf(loop);

  const isSame = (list: Node): boolean =>
    context.sourceCode.getText(list) === target ||
    (list.type === "Identifier" && rest.has(list.name));

  return isCopyOf(right, isSame) || (right.type === "Identifier" && rest.has(right.name));
}

function accumulatesByCopy(call: ESTree.CallExpression): boolean {
  const [step] = call.arguments;

  if (calledMethod(call) !== "reduce" || step === undefined || !("params" in step)) return false;

  const [found] = step.params;

  if (found?.type !== "Identifier" || step.body === null) return false;

  const isFound = (list: Node) => list.type === "Identifier" && list.name === found.name;

  return step.body.type === "BlockStatement"
    ? someWithin(
        step.body,
        (inner) =>
          inner.type === "ReturnStatement" &&
          inner.argument !== null &&
          isCopyOf(inner.argument, isFound),
      )
    : isCopyOf(step.body, isFound);
}

export const loopOverPagesRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Refuse a function that calls itself once per page or list element, and a loop that copies its whole list at each step.",
    },
    messages: {
      page: "Each page adds a nesting level that every later value passes through, so many pages end in a stack overflow or hold every page in memory. Read the pages in a loop: do { ... } while (cursor !== null).",
      element:
        "Each step copies everything found so far or everything left, so the work grows with the square of the length. Go through the list or the pages in a loop that pushes into one array, and take the next element by its index.",
    },
  },
  createOnce(context) {
    return {
      AssignmentExpression(node) {
        if (growsByCopy(context, node)) context.report({ node, messageId: "element" });
      },
      CallExpression(call) {
        if (accumulatesByCopy(call)) context.report({ node: call, messageId: "element" });

        const self = callerOfItself(call);

        if (self === null) return;

        const isAlone = isOnlySelfCall(call, self);
        const copies =
          ((isAlone || takesRest(call, self)) && spreadsResult(call, self)) ||
          (isAlone && copiesFound(context, call));

        if (copies) context.report({ node: call, messageId: "element" });
        else if (followsPages(context, call, self)) {
          context.report({ node: call, messageId: "page" });
        }
      },
    };
  },
});
