import type { Context, ESTree, Scope, Variable } from "@oxlint/plugins";

type Node = ESTree.Node;

const MAX_RESOLVED = 4;

const FUNCTIONS = new Set(["FunctionDeclaration", "FunctionExpression", "ArrowFunctionExpression"]);

const WRAPPERS = new Set(["AwaitExpression", "ChainExpression", "TSNonNullExpression"]);

export const IN_PAGE = new Set(["evaluate", "evaluateAll", "$eval", "$$eval"]);

export function variableOf(context: Context, identifier: Node): Variable | null {
  if (identifier.type !== "Identifier") return null;

  let scope: Scope | null = context.sourceCode.getScope(identifier);

  while (scope !== null) {
    const variable = scope.set.get(identifier.name);

    if (variable !== undefined) return variable;

    scope = scope.upper;
  }

  return null;
}

export function initOf(context: Context, identifier: Node): Node | null {
  const node = variableOf(context, identifier)?.defs[0]?.node;

  return node?.type === "VariableDeclarator" && node.id.type === "Identifier" ? node.init : null;
}

export function unwrapped(node: Node): Node {
  if (node.type === "AwaitExpression") return unwrapped(node.argument);

  if (node.type === "ChainExpression" || node.type === "TSNonNullExpression") {
    return unwrapped(node.expression);
  }

  return node;
}

export function methodOf(node: Node | null | undefined): string | null {
  if (node?.type !== "CallExpression" || node.callee.type !== "MemberExpression") return null;

  const { computed, property } = node.callee;

  return !computed && property.type === "Identifier" ? property.name : null;
}

export function receiverOf(call: ESTree.CallExpression): Node | null {
  return call.callee.type === "MemberExpression" ? call.callee.object : null;
}

export function calledName(node: Node | null | undefined): string | null {
  if (node?.type !== "CallExpression") return null;

  return node.callee.type === "Identifier" ? node.callee.name : methodOf(node);
}

export function isFunction(node: Node): node is ESTree.Function | ESTree.ArrowFunctionExpression {
  return FUNCTIONS.has(node.type);
}

export function ancestorsOf(node: Node): Array<Node> {
  const found: Array<Node> = [];

  for (let parent = node.parent; parent !== null; parent = parent.parent) found.push(parent);

  return found;
}

export function functionAround(node: Node): Node | null {
  return ancestorsOf(node).find((each) => isFunction(each)) ?? null;
}

export function outerFunction(node: Node): Node | null {
  return ancestorsOf(node).findLast((each) => isFunction(each)) ?? null;
}

export function isWithin(node: Node, outer: Node): boolean {
  return node.range[0] >= outer.range[0] && node.range[1] <= outer.range[1];
}

export function siblingsOf(node: Node): {
  readonly list: ReadonlyArray<Node>;
  readonly at: number;
} {
  const { parent } = node;
  const list: ReadonlyArray<Node> =
    parent?.type === "BlockStatement" || parent?.type === "Program" ? parent.body : [];

  return { list, at: list.indexOf(node) };
}

export function statementOf(node: Node): Node {
  const above = [node, ...ancestorsOf(node)];

  return above.find((each) => siblingsOf(each).at !== -1) ?? node;
}

export function throughWrappers(node: Node): Node {
  return node.parent !== null && WRAPPERS.has(node.parent.type)
    ? throughWrappers(node.parent)
    : node;
}

export function propertyOf(node: Node | undefined, name: string): Node | null {
  if (node?.type !== "ObjectExpression") return null;

  for (const property of node.properties) {
    if (
      property.type === "Property" &&
      property.key.type === "Identifier" &&
      property.key.name === name
    ) {
      return property.value;
    }
  }

  return null;
}

export function nameOf(node: Node | null | undefined): string | null {
  if (node?.type === "Identifier") return node.name;

  if (node?.type === "ChainExpression") return nameOf(node.expression);

  return node?.type === "MemberExpression" && !node.computed && node.property.type === "Identifier"
    ? node.property.name
    : null;
}

export function valuesOf(context: Context, identifier: Node): ReadonlyArray<Node> {
  const variable = variableOf(context, identifier);
  const init = initOf(context, identifier);

  const written = (variable?.references ?? []).flatMap((reference) => {
    const { parent } = reference.identifier;

    return parent?.type === "AssignmentExpression" && parent.left === reference.identifier
      ? [parent.right]
      : [];
  });

  return init === null ? written : [init, ...written];
}

export function readsOf(context: Context, declared: Node): ReadonlyArray<Node> {
  return (variableOf(context, declared)?.references ?? []).flatMap((reference) =>
    reference.isRead() ? [reference.identifier] : [],
  );
}

function isRewritten(context: Context, node: Node): boolean {
  const writes = (variableOf(context, node)?.references ?? []).filter((each) => each.isWrite());

  return writes.some(({ identifier }) => identifier.parent?.type !== "VariableDeclarator");
}

export function resolved(context: Context, node: Node, depth = 0): Node {
  const bare = unwrapped(node);
  const init = depth < MAX_RESOLVED && !isRewritten(context, bare) ? initOf(context, bare) : null;

  return init === null ? bare : resolved(context, init, depth + 1);
}

export function namedBy(node: Node): Node | null {
  if (node.type === "FunctionDeclaration") return node.id;

  return node.parent?.type === "VariableDeclarator" ? node.parent.id : null;
}

export function importedName(context: Context, identifier: Node): string | null {
  const definition = variableOf(context, identifier)?.defs[0];

  return definition?.type === "ImportBinding" &&
    definition.node.type === "ImportSpecifier" &&
    definition.node.imported.type === "Identifier"
    ? definition.node.imported.name
    : null;
}

export type Constant = string | number | boolean | null | undefined;

export function arithmetic(operator: string, left: number, right: number): number | undefined {
  if (operator === "+") return left + right;

  if (operator === "-") return left - right;

  if (operator === "*") return left * right;

  return operator === "/" ? left / right : undefined;
}

export function constantOf(context: Context, node: Node): Constant {
  const value = resolved(context, node);

  if (value.type === "Literal") {
    return typeof value.value === "object" || typeof value.value === "bigint"
      ? undefined
      : value.value;
  }

  if (value.type === "UnaryExpression" && value.operator === "-") {
    const positive = constantOf(context, value.argument);

    return typeof positive === "number" ? -positive : undefined;
  }

  if (value.type !== "BinaryExpression") return undefined;

  const left = constantOf(context, value.left);
  const right = constantOf(context, value.right);

  return typeof left === "number" && typeof right === "number"
    ? arithmetic(value.operator, left, right)
    : undefined;
}
