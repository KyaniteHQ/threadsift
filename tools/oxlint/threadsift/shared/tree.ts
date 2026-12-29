import type { ESTree } from "@oxlint/plugins";

type Node = ESTree.Node;

export type FunctionNode = ESTree.Function | ESTree.ArrowFunctionExpression;

function isNode(value: unknown): value is Node {
  return typeof value === "object" && value !== null && "type" in value && "range" in value;
}

const BESIDE_TREE: ReadonlySet<string> = new Set(["parent", "tokens", "comments"]);

const children = new WeakMap<Node, ReadonlyArray<Node>>();

export function childrenOf(node: Node): ReadonlyArray<Node> {
  const known = children.get(node);

  if (known !== undefined) return known;

  const found: Array<Node> = [];
  const held: ReadonlyArray<readonly [string, unknown]> = Object.entries(node);

  for (const [key, value] of held) {
    if (typeof value !== "object" || value === null || BESIDE_TREE.has(key)) continue;

    const values: ReadonlyArray<unknown> = Array.isArray(value) ? value : [value];

    for (const each of values) if (isNode(each)) found.push(each);
  }

  children.set(node, found);

  return found;
}

export function someWithin(node: Node, matches: (inner: Node) => boolean): boolean {
  return matches(node) || childrenOf(node).some((child) => someWithin(child, matches));
}

export function namesWithin(node: Node, name: string): boolean {
  return someWithin(node, (inner) => inner.type === "Identifier" && inner.name === name);
}

export function propertyOf(node: Node): string | null {
  if (node.type !== "MemberExpression" || node.computed) return null;

  return node.property.type === "Identifier" ? node.property.name : null;
}

export function calledMethod(node: Node | null | undefined): string | null {
  return node?.type === "CallExpression" ? propertyOf(node.callee) : null;
}

export function enclosing(start: Node, types: ReadonlySet<string>): Node | null {
  for (let node = start.parent; node !== null; node = node.parent) {
    if (types.has(node.type)) return node;
  }

  return null;
}

export function calledName(node: Node | null | undefined): string | null {
  if (node?.type !== "CallExpression") return null;

  return node.callee.type === "Identifier" ? node.callee.name : propertyOf(node.callee);
}

export function keyOf(property: Node): string | null {
  if (!("key" in property) || !("computed" in property) || property.computed) return null;

  if (property.key?.type === "Literal") return String(property.key.value);

  return property.key?.type === "Identifier" ? property.key.name : null;
}

export function precedes(first: Node, second: Node): boolean {
  return first.range[1] <= second.range[0];
}

export function contains(outer: Node, inner: Node): boolean {
  return outer.range[0] <= inner.range[0] && inner.range[1] <= outer.range[1];
}

export function exits(statement: Node | null): boolean {
  const last = statement?.type === "BlockStatement" ? statement.body.at(-1) : statement;

  return last?.type === "ReturnStatement" || last?.type === "ThrowStatement";
}

export const LOOPS: ReadonlySet<string> = new Set([
  "DoWhileStatement",
  "ForInStatement",
  "ForOfStatement",
  "ForStatement",
  "WhileStatement",
]);

export function bodyOf(node: Node): Node | null {
  return isFunction(node) ? node.body : null;
}

export const PRINTS = /^(?:console\.\w+|process\.std(?:err|out)\.write)$/u;

export const FUNCTIONS: ReadonlySet<string> = new Set([
  "FunctionDeclaration",
  "FunctionExpression",
  "ArrowFunctionExpression",
]);

export function isFunction(node: Node): node is FunctionNode {
  return FUNCTIONS.has(node.type);
}

export function functionAround(node: Node): FunctionNode | null {
  for (let at = node.parent; at !== null; at = at.parent) if (isFunction(at)) return at;

  return null;
}

export const HOLDERS: ReadonlySet<string> = new Set([...FUNCTIONS, "Program"]);

export const CLASSES: ReadonlySet<string> = new Set(["ClassBody"]);

export const CONSTANT_NAME = /^[A-Z][A-Z\d_]*$/u;

export function isNothing(node: Node): boolean {
  return (
    (node.type === "Literal" && node.value === null) ||
    (node.type === "Identifier" && node.name === "undefined")
  );
}
