import type { ESTree } from "@oxlint/plugins";

type Node = ESTree.Node;

export type FunctionNode = ESTree.Function | ESTree.ArrowFunctionExpression;

export function isFunction(node: Node): node is FunctionNode {
  return (
    node.type === "FunctionDeclaration" ||
    node.type === "FunctionExpression" ||
    node.type === "ArrowFunctionExpression"
  );
}

function isNode(value: unknown): value is Node {
  return typeof value === "object" && value !== null && "type" in value && "range" in value;
}

function childrenOf(node: Node): Array<Node> {
  return Object.entries(node).flatMap(([key, value]: readonly [string, unknown]) => {
    if (key === "parent") return [];

    return (Array.isArray(value) ? value : [value]).filter((each) => isNode(each));
  });
}

function collected(node: Node, into: Array<Node>, enters: (child: Node) => boolean): Array<Node> {
  for (const child of childrenOf(node)) {
    into.push(child);

    if (enters(child)) collected(child, into, enters);
  }

  return into;
}

export function nodesIn(node: Node): Array<Node> {
  return collected(node, [node], () => true);
}

export function ownNodesOf(scope: Node): Array<Node> {
  return collected(scope, [], (child) => !isFunction(child));
}

export function functionAround(node: Node): FunctionNode | null {
  for (let { parent } = node; parent !== null; { parent } = parent) {
    if (isFunction(parent)) return parent;
  }

  return null;
}

export function moduleFunctions(program: ESTree.Program): ReadonlyMap<string, FunctionNode> {
  const found = new Map<string, FunctionNode>();

  for (const statement of program.body) {
    const declared = "declaration" in statement ? statement.declaration : statement;

    if (declared?.type === "FunctionDeclaration" && declared.id !== null) {
      found.set(declared.id.name, declared);
    }

    if (declared?.type !== "VariableDeclaration") continue;

    for (const { id, init } of declared.declarations) {
      if (id.type === "Identifier" && init !== null && isFunction(init)) found.set(id.name, init);
    }
  }

  return found;
}

export function calledName(node: Node): string | null {
  return node.type === "CallExpression" && node.callee.type === "Identifier"
    ? node.callee.name
    : null;
}

export function memberName(node: Node): string | null {
  return node.type === "MemberExpression" && !node.computed && node.property.type === "Identifier"
    ? node.property.name
    : null;
}

export function calledMember(node: Node): string | null {
  return node.type === "CallExpression" ? memberName(node.callee) : null;
}
