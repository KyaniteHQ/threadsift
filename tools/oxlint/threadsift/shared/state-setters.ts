import type { Context, ESTree } from "@oxlint/plugins";

import { definitionOf } from "./bindings.ts";
import {
  contains,
  functionAround,
  isBefore,
  isFunction,
  leaves,
  memberName,
  nodesIn,
  ownNodes,
} from "./node-walk.ts";
import type { FunctionNode, Node } from "./node-walk.ts";
import { requestIn } from "./web-requests.ts";

export type Setter =
  | Readonly<{ kind: "state"; owner: ESTree.VariableDeclarator }>
  | Readonly<{ kind: "given" }>;

const STATE_HOOK = /^use\w*State$/u;

const FRESHNESS = new Set(["aborted", "current"]);

function isReducer({ id, init }: ESTree.VariableDeclarator, name: string): boolean {
  const [, dispatch] = id.type === "ArrayPattern" ? id.elements : [];

  return (
    dispatch?.type === "Identifier" &&
    dispatch.name === name &&
    init?.type === "CallExpression" &&
    init.callee.type === "Identifier" &&
    init.callee.name === "useReducer"
  );
}

export function setterOf(context: Context, callee: Node): Setter | null {
  if (callee.type !== "Identifier") return null;

  const definition = definitionOf(context, callee);

  if (definition === null) return null;

  if (definition.type === "Parameter") return { kind: "given" };

  const { node } = definition;

  if (node.type !== "VariableDeclarator") return null;

  if (node.id.type === "ObjectPattern" || isReducer(node, callee.name)) return { kind: "given" };

  const [, second] = node.id.type === "ArrayPattern" ? node.id.elements : [];
  const { init } = node;

  return second?.type === "Identifier" &&
    second.name === callee.name &&
    init?.type === "CallExpression" &&
    init.callee.type === "Identifier" &&
    STATE_HOOK.test(init.callee.name)
    ? { kind: "state", owner: node }
    : null;
}

export function isUpdate(argument: Node | undefined): boolean {
  return argument !== undefined && isFunction(argument) && argument.params.length > 0;
}

function asks(context: Context, test: Node): boolean {
  return ownNodes(test).some((node) => {
    if (node.type === "CallExpression") return true;

    if (node.type === "MemberExpression") return FRESHNESS.has(memberName(node) ?? "");

    if (node.type !== "Identifier") return false;

    const definition = definitionOf(context, node);

    return (
      definition?.type === "Variable" &&
      definition.parent?.type === "VariableDeclaration" &&
      definition.parent.kind === "let"
    );
  });
}

export function asksFreshness(context: Context, test: Node, holds: boolean): boolean {
  if (test.type === "UnaryExpression" && test.operator === "!") {
    return asksFreshness(context, test.argument, !holds);
  }

  if (test.type !== "LogicalExpression") return asks(context, test);

  const sides = new Set([test.left, test.right].map((side) => asksFreshness(context, side, holds)));

  return (test.operator === "&&") === holds ? sides.has(true) : !sides.has(false);
}

function leftBefore(context: Context, block: ESTree.BlockStatement, child: Node, after: number) {
  return block.body.some(
    (statement) =>
      statement.type === "IfStatement" &&
      statement.range[0] >= after &&
      isBefore(statement, child) &&
      leaves(statement.consequent) &&
      asksFreshness(context, statement.test, false),
  );
}

export function isGuardedAfter(
  context: Context,
  node: Node,
  owner: FunctionNode,
  after: number,
): boolean {
  let child = node;

  for (let at = node.parent; at !== null && child !== owner; at = at.parent) {
    const guards =
      ((at.type === "IfStatement" || at.type === "ConditionalExpression") &&
        child !== at.test &&
        asksFreshness(context, at.test, child === at.consequent)) ||
      (at.type === "LogicalExpression" &&
        child === at.right &&
        asksFreshness(context, at.left, at.operator === "&&")) ||
      (at.type === "BlockStatement" && leftBefore(context, at, child, after));

    if (guards) return true;

    child = at;
  }

  return false;
}

function awaitedAssignment(identifier: Extract<Node, { type: "Identifier" }>): Node | null {
  const owner = functionAround(identifier);
  const nodes = owner?.body === null || owner === null ? [] : ownNodes(owner.body);

  for (const node of nodes) {
    if (
      node.type === "AssignmentExpression" &&
      node.left.type === "Identifier" &&
      node.left.name === identifier.name &&
      ownNodes(node.right).some(({ type }) => type === "AwaitExpression")
    ) {
      return node.right;
    }
  }

  return null;
}

export function awaitedInitOf(
  context: Context,
  identifier: Extract<Node, { type: "Identifier" }>,
): Node | null {
  const node = definitionOf(context, identifier)?.node;

  if (node?.type !== "VariableDeclarator") return null;

  if (node.init === null) return awaitedAssignment(identifier);

  return ownNodes(node.init).some(({ type }) => type === "AwaitExpression") ? node.init : null;
}

export function carriesRead(context: Context, call: ESTree.CallExpression): boolean {
  return call.arguments.some((argument) =>
    [...nodesIn(argument)].some((node) => {
      if (node.type === "AwaitExpression") {
        return requestIn(context, node.argument, "read") !== null;
      }

      if (node.type !== "Identifier") return false;

      const init = awaitedInitOf(context, node);

      return init !== null && requestIn(context, init, "read") !== null;
    }),
  );
}

export function isInCatch(node: Node): boolean {
  const owner = functionAround(node);

  for (let at = node.parent; at !== null && at !== owner; at = at.parent) {
    if (at.type === "CatchClause") return true;
  }

  return false;
}

export function isAwaitedBy(awaited: ESTree.AwaitExpression, call: Node): boolean {
  return isBefore(awaited, call) || contains(call, awaited);
}
