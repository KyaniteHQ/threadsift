import type { Context, ESTree } from "@oxlint/plugins";

export type Node = ESTree.Node;

export type FunctionNode = ESTree.Function | ESTree.ArrowFunctionExpression;

const TYPE_POSITIONS = new Set(["parent", "typeAnnotation", "returnType", "typeArguments"]);

function isNode(value: unknown): value is Node {
  return (
    typeof value === "object" && value !== null && "type" in value && typeof value.type === "string"
  );
}

export function isFunction(node: Node): node is FunctionNode {
  return (
    node.type === "FunctionDeclaration" ||
    node.type === "FunctionExpression" ||
    node.type === "ArrowFunctionExpression"
  );
}

const children = new WeakMap<Node, ReadonlyArray<Node>>();

function childrenOf(node: Node): ReadonlyArray<Node> {
  const known = children.get(node);

  if (known !== undefined) return known;

  const found: Array<Node> = [];
  const entries: ReadonlyArray<readonly [string, unknown]> = Object.entries(node);

  for (const [key, value] of entries) {
    if (typeof value !== "object" || value === null || TYPE_POSITIONS.has(key)) continue;

    const values: ReadonlyArray<unknown> = Array.isArray(value) ? value : [value];

    for (const each of values) if (isNode(each)) found.push(each);
  }

  children.set(node, found);

  return found;
}

export function* nodesIn(
  node: Node,
  enters: (inner: Node) => boolean = () => true,
): Generator<Node> {
  yield node;

  if (!enters(node)) return;

  for (const child of childrenOf(node)) yield* nodesIn(child, enters);
}

export function* typeNodes(type: Node): Generator<Node> {
  yield type;

  for (const [key, value] of Object.entries(type)) {
    if (key === "parent") continue;

    const values: ReadonlyArray<unknown> = Array.isArray(value) ? value : [value];

    for (const each of values) if (isNode(each)) yield* typeNodes(each);
  }
}

export function ownNodes(node: Node): Array<Node> {
  return [...nodesIn(node, (inner) => !isFunction(inner))];
}

export function bodyNodes(owner: FunctionNode): Array<Node> {
  return owner.body === null ? [] : ownNodes(owner.body);
}

export function functionAround(node: Node): FunctionNode | null {
  for (let at = node.parent; at !== null; at = at.parent) if (isFunction(at)) return at;

  return null;
}

export function functionsAround(node: Node): Array<FunctionNode> {
  const around: Array<FunctionNode> = [];

  for (let at = functionAround(node); at !== null; at = functionAround(at)) around.push(at);

  return around;
}

export function textOf(context: Context, node: Node): string {
  return context.sourceCode.getText(node).replaceAll(/\s+/gu, " ");
}

export function memberName(node: Node): string | null {
  return node.type === "MemberExpression" && !node.computed && node.property.type === "Identifier"
    ? node.property.name
    : null;
}

export function unwrapped(node: Node): Node {
  return node.type === "TSAsExpression" ||
    node.type === "TSSatisfiesExpression" ||
    node.type === "ParenthesizedExpression"
    ? unwrapped(node.expression)
    : node;
}

export function calledName({ callee }: ESTree.CallExpression): string | null {
  return callee.type === "Identifier" ? callee.name : memberName(callee);
}

const EXITS = new Set(["ReturnStatement", "ThrowStatement", "ContinueStatement", "BreakStatement"]);

export function leaves(statement: Node | null): boolean {
  if (statement === null) return false;

  return (
    EXITS.has(statement.type) ||
    (statement.type === "BlockStatement" && statement.body.some((each) => leaves(each)))
  );
}

export function isBefore(first: Node, second: Node): boolean {
  return first.range[1] <= second.range[0];
}

export function contains(outer: Node, inner: Node): boolean {
  return outer.range[0] <= inner.range[0] && inner.range[1] <= outer.range[1];
}
