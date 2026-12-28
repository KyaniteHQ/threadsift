import type { ESTree } from "@oxlint/plugins";

type Node = ESTree.Node;

function isNode(value: unknown): value is Node {
  return typeof value === "object" && value !== null && "type" in value && "range" in value;
}

const BESIDE_TREE: ReadonlySet<string> = new Set(["parent", "tokens", "comments"]);

export function childrenOf(node: Node): Array<Node> {
  const held: ReadonlyArray<readonly [string, unknown]> = Object.entries(node);

  return held
    .filter(([key]) => !BESIDE_TREE.has(key))
    .flatMap(([, value]) => {
      const values: ReadonlyArray<unknown> = Array.isArray(value) ? value : [value];

      return values.filter((each) => isNode(each));
    });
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

export function calledMethod(node: Node): string | null {
  return node.type === "CallExpression" ? propertyOf(node.callee) : null;
}

export function enclosing(start: Node, types: ReadonlySet<string>): Node | null {
  for (let node = start.parent; node !== null; node = node.parent) {
    if (types.has(node.type)) return node;
  }

  return null;
}

export const FUNCTIONS: ReadonlySet<string> = new Set([
  "FunctionDeclaration",
  "FunctionExpression",
  "ArrowFunctionExpression",
]);
