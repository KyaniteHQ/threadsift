import type { Context, ESTree } from "@oxlint/plugins";

import {
  ancestorsOf,
  calledName,
  functionAround,
  isFunction,
  isWithin,
  propertyOf,
  resolved,
} from "./test-syntax.ts";

type Node = ESTree.Node;

const DECLARES = /^(?:it|test|describe|suite)$/u;

function rootName(node: Node): string | null {
  if (node.type === "Identifier") return node.name;

  if (node.type === "MemberExpression") return rootName(node.object);

  return node.type === "CallExpression" ? rootName(node.callee) : null;
}

function isTestBody(node: Node): boolean {
  const call = node.parent;

  if (call?.type !== "CallExpression" || !call.arguments.some((argument) => argument === node)) {
    return false;
  }

  return (
    DECLARES.test(rootName(call.callee) ?? "") &&
    !/^(?:describe|suite|step)$/u.test(calledName(call) ?? "")
  );
}

function sidesOf(node: Node): ReadonlyArray<Node> {
  if (node.type === "IfStatement" || node.type === "ConditionalExpression") {
    return node.alternate === null ? [node.consequent] : [node.consequent, node.alternate];
  }

  return node.type === "LogicalExpression" ? [node.right] : [];
}

function isOwnWay(node: Node): boolean {
  if (isFunction(node) || node.type === "SwitchCase" || node.type === "CatchClause") return true;

  return node.parent !== null && sidesOf(node.parent).includes(node);
}

function isOnEveryWay(step: Node, exit: Node, body: Node): boolean {
  const way = [step, ...ancestorsOf(step)];
  const end = way.indexOf(body);

  return end !== -1 && way.slice(0, end).every((each) => !isOwnWay(each) || isWithin(exit, each));
}

export function isAssertionCall(context: Context, node: ESTree.CallExpression): boolean {
  return /\b(?:assert|expect)\b/u.test(context.sourceCode.getText(node.callee));
}

export function leavesEarly(
  node: ESTree.ReturnStatement,
  asserted: ReadonlyArray<ESTree.CallExpression>,
): boolean {
  if (node.argument !== null) return false;

  const around = functionAround(node);

  return (
    around !== null &&
    isTestBody(around) &&
    !asserted.some((each) => each.range[1] <= node.range[0] && isOnEveryWay(each, node, around))
  );
}

export function skippedOption(context: Context, node: ESTree.CallExpression): Node | null {
  if (!DECLARES.test(rootName(node.callee) ?? "")) return null;

  for (const argument of node.arguments) {
    if (argument.type === "SpreadElement") continue;

    const options = resolved(context, argument);

    for (const name of ["skip", "todo"]) {
      const value = propertyOf(options, name);

      if (value !== null && !(value.type === "Literal" && value.value === false)) return argument;
    }
  }

  return null;
}
