import type { Context, ESTree } from "@oxlint/plugins";

import { calledAs, definitionOf } from "./bindings.ts";
import { browserName, valueOf } from "./browser-names.ts";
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
import { importedFrom, localFunction, mentions, requestIn } from "./web-requests.ts";

export type Setter =
  | Readonly<{ kind: "state"; owner: ESTree.VariableDeclarator }>
  | Readonly<{ kind: "given" }>;

const STATE_HOOK = /^use\w*State$/u;

const FRESHNESS = new Set(["aborted", "current"]);

const FRESH_TEXT = /\.(?:aborted|current)\b/u;

type Identifier = Extract<Node, { type: "Identifier" }>;

export function setterOf(context: Context, callee: Node): Setter | null {
  if (callee.type !== "Identifier") return null;

  const definition = definitionOf(context, callee);

  if (definition === null) return null;

  if (definition.type === "Parameter") return { kind: "given" };

  const { node } = definition;

  if (node.type !== "VariableDeclarator") return null;

  if (node.id.type === "ObjectPattern") return { kind: "given" };

  const [, second] = node.id.type === "ArrayPattern" ? node.id.elements : [];

  if (
    second?.type !== "Identifier" ||
    second.name !== callee.name ||
    node.init?.type !== "CallExpression"
  ) {
    return null;
  }

  const hook = calledAs(context, node.init);

  if (hook === "useReducer") return { kind: "given" };

  return STATE_HOOK.test(hook) ? { kind: "state", owner: node } : null;
}

export function isUpdate(argument: Node | undefined): boolean {
  return argument !== undefined && isFunction(argument) && argument.params.length > 0;
}

function isOuterFlag(context: Context, node: Identifier): boolean {
  const definition = definitionOf(context, node);

  return (
    definition?.type === "Variable" &&
    definition.parent?.type === "VariableDeclaration" &&
    definition.parent.kind === "let" &&
    functionAround(definition.node) !== functionAround(node)
  );
}

export function asksThrough(context: Context, { callee }: ESTree.CallExpression): boolean {
  if (callee.type === "MemberExpression") {
    const object = valueOf(context, callee.object);

    if (object.type === "CallExpression") return true;

    if (object.type !== "Identifier" || browserName(context, object) !== null) return false;

    const { type, node } = definitionOf(context, object) ?? {};

    return (
      type === "Parameter" ||
      (type === "Variable" &&
        node?.type === "VariableDeclarator" &&
        awaitedInitOf(context, object) === null)
    );
  }

  if (callee.type !== "Identifier") return false;

  const definition = definitionOf(context, callee);
  const imported = importedFrom(context, definition);

  if (imported !== null) return mentions(imported.file, imported.name, FRESH_TEXT);

  const local = localFunction(context, callee);

  return local === null
    ? definition !== null && definition.type !== "ImportBinding"
    : [...nodesIn(local)].some((node) => FRESHNESS.has(memberName(node) ?? ""));
}

function asks(context: Context, test: Node): boolean {
  return ownNodes(test).some((node) => {
    if (node.type === "CallExpression") return asksThrough(context, node);

    if (node.type === "MemberExpression") return FRESHNESS.has(memberName(node) ?? "");

    return node.type === "Identifier" && isOuterFlag(context, node);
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
        at.range[0] >= after &&
        asksFreshness(context, at.test, child === at.consequent)) ||
      (at.type === "LogicalExpression" &&
        child === at.right &&
        at.range[0] >= after &&
        asksFreshness(context, at.left, at.operator === "&&")) ||
      (at.type === "BlockStatement" && leftBefore(context, at, child, after));

    if (guards) return true;

    child = at;
  }

  return false;
}

function awaitedAssignment(identifier: Identifier): Node | null {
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

export function awaitedInitOf(context: Context, identifier: Identifier): Node | null {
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
