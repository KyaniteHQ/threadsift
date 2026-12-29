import type { Context, Definition, ESTree, Scope, Variable } from "@oxlint/plugins";

type Node = ESTree.Node;

type Name = Extract<Node, { readonly type: "Identifier" }>;

const MAX_DEPTH = 6;

function isNode(value: unknown): value is Node {
  return typeof value === "object" && value !== null && "type" in value && "range" in value;
}

const BESIDE_TREE: ReadonlySet<string> = new Set(["parent", "tokens", "comments"]);

export function someWithin(node: Node, matches: (inner: Node) => boolean): boolean {
  if (matches(node)) return true;

  const held: ReadonlyArray<readonly [string, unknown]> = Object.entries(node);

  return held.some(
    ([key, value]) =>
      !BESIDE_TREE.has(key) &&
      [value].flat().some((each) => isNode(each) && someWithin(each, matches)),
  );
}

function variableOf(context: Context, identifier: ESTree.Node): Variable | null {
  if (identifier.type !== "Identifier") return null;

  let scope: Scope | null = context.sourceCode.getScope(identifier);

  while (scope !== null) {
    const variable = scope.set.get(identifier.name);

    if (variable !== undefined) return variable;

    scope = scope.upper;
  }

  return null;
}

export function definitionOf(context: Context, identifier: Name): Definition | null {
  return variableOf(context, identifier)?.defs[0] ?? null;
}

function bare(node: Node): Node {
  return node.type === "ChainExpression" ||
    node.type === "ParenthesizedExpression" ||
    node.type === "TSAsExpression" ||
    node.type === "TSNonNullExpression" ||
    node.type === "TSSatisfiesExpression"
    ? bare(node.expression)
    : node;
}

export function functionAround(node: Node): Node | null {
  for (let at = node.parent; at !== null; at = at.parent) if ("params" in at) return at;

  return null;
}

export function valueOf(context: Context, node: Node, depth = 0): Node {
  const at = bare(node);

  if (at.type !== "Identifier" || depth > MAX_DEPTH) return at;

  const { node: declared, parent } = definitionOf(context, at) ?? { node: null, parent: null };

  return declared?.type === "VariableDeclarator" &&
    declared.id.type === "Identifier" &&
    declared.init !== null &&
    parent?.type === "VariableDeclaration" &&
    parent.kind === "const"
    ? valueOf(context, declared.init, depth + 1)
    : at;
}

export function keyName(key: ESTree.PropertyKey, computed: boolean): string | null {
  if (key.type === "Literal") return String(key.value);

  return key.type === "Identifier" && !computed ? key.name : null;
}

export function memberName({ property, computed }: ESTree.MemberExpression): string | null {
  return property.type === "PrivateIdentifier" ? null : keyName(property, computed);
}

export function nameOf(node: Node): string | null {
  if (node.type === "Identifier") return node.name;

  return node.type === "MemberExpression" ? memberName(node) : null;
}

export function usesOf(context: Context, declared: ESTree.BindingIdentifier): Array<ESTree.Node> {
  return (variableOf(context, declared)?.references ?? []).flatMap(({ identifier }) =>
    identifier.range[0] === declared.range[0] ? [] : [identifier],
  );
}
