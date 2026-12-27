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

function childrenOf(node: Node): Array<Node> {
  const entries: ReadonlyArray<readonly [string, unknown]> = Object.entries(node);

  return entries.flatMap(([key, value]) => {
    if (TYPE_POSITIONS.has(key)) return [];

    const values: ReadonlyArray<unknown> = Array.isArray(value) ? value : [value];

    return values.filter((each) => isNode(each));
  });
}

export function* nodesIn(
  node: Node,
  enters: (inner: Node) => boolean = () => true,
): Generator<Node> {
  yield node;

  if (!enters(node)) return;

  for (const child of childrenOf(node)) yield* nodesIn(child, enters);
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
  const inner = functionAround(node);

  return inner === null ? [] : [inner, ...functionsAround(inner)];
}

export function textOf(context: Context, node: Node): string {
  return context.sourceCode.getText(node).replaceAll(/\s+/gu, " ");
}

export function memberName(node: Node): string | null {
  return node.type === "MemberExpression" && !node.computed && node.property.type === "Identifier"
    ? node.property.name
    : null;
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
