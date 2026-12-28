import type { Context, ESTree } from "@oxlint/plugins";

import {
  ancestorsOf,
  calledName,
  functionAround,
  methodOf,
  nameOf,
  propertyOf,
  receiverOf,
  resolved,
  unwrapped,
  variableOf,
} from "./test-syntax.ts";

type Node = ESTree.Node;

const SEALED = /sealed/iu;

const DIFFERS = new Set(["notEqual", "notStrictEqual", "notDeepEqual", "notDeepStrictEqual"]);

const MATCHES = new Set(["toBe", "toEqual", "toStrictEqual"]);

const DECLARES = /^(?:it|test|describe|suite)$/u;

const MAX_ORIGINS = 3;

function originOf(context: Context, node: Node, depth = 0): string {
  const bare = unwrapped(node);
  const own = context.sourceCode.getText(bare);

  if (depth >= MAX_ORIGINS || bare.type !== "Identifier") return own;

  const definition = variableOf(context, bare)?.defs[0];

  if (definition?.node.type !== "VariableDeclarator" || definition.node.init === null) return own;

  const { id, init } = definition.node;

  const key =
    id.type === "ObjectPattern"
      ? id.properties.find(
          (property) => property.type === "Property" && nameOf(property.value) === bare.name,
        )
      : undefined;

  const from = key?.type === "Property" ? context.sourceCode.getText(key.key) : "";

  return `${own} ${from} ${originOf(context, init, depth + 1)}`;
}

function bothSealed(context: Context, sides: ReadonlyArray<Node | undefined>): boolean {
  return (
    sides.length === 2 &&
    sides.every((side) => side !== undefined && SEALED.test(originOf(context, side)))
  );
}

function subjectOfNot(node: ESTree.CallExpression): Node | undefined {
  const not = receiverOf(node);

  if (not?.type !== "MemberExpression" || nameOf(not) !== "not") return undefined;

  const { object } = not;

  return object.type === "CallExpression" && calledName(object) === "expect"
    ? object.arguments.find((each) => each.type !== "SpreadElement")
    : undefined;
}

export function comparesSeals(context: Context, node: ESTree.CallExpression): boolean {
  const name = methodOf(node) ?? "";
  const receiver = receiverOf(node);
  const given = node.arguments.filter((each) => each.type !== "SpreadElement");

  if (DIFFERS.has(name) && receiver?.type === "Identifier" && receiver.name === "assert") {
    return bothSealed(context, given.slice(0, 2));
  }

  return MATCHES.has(name) && bothSealed(context, [subjectOfNot(node), given[0]]);
}

export function comparesSealsIn(context: Context, node: ESTree.BinaryExpression): boolean {
  if (node.operator !== "!==" && node.operator !== "!=") return false;

  const isAsserted = ancestorsOf(node).some(
    (each) =>
      each.type === "CallExpression" &&
      (/^(?:assert|expect|ok)$/u.test(calledName(each) ?? "") ||
        nameOf(receiverOf(each)) === "assert"),
  );

  return isAsserted && bothSealed(context, [node.left, node.right]);
}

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

export function leavesEarly(context: Context, node: ESTree.ReturnStatement): boolean {
  if (node.argument !== null) return false;

  const around = functionAround(node);

  return (
    around !== null &&
    isTestBody(around) &&
    !/\b(?:assert|expect)\b/u.test(
      context.sourceCode.getText(around).slice(0, node.range[0] - around.range[0]),
    )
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
