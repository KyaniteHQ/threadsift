import type { Context, ESTree, Scope, Variable } from "@oxlint/plugins";

const MAX_ALIAS_DEPTH = 4;

export function variableAt(context: Context, node: ESTree.Node, name: string): Variable | null {
  let scope: Scope | null = context.sourceCode.getScope(node);

  while (scope !== null) {
    const variable = scope.set.get(name);

    if (variable !== undefined) return variable;

    scope = scope.upper;
  }

  return null;
}

export function valueAt(context: Context, node: ESTree.Node, name: string): ESTree.Node | null {
  const definition = variableAt(context, node, name)?.defs[0];
  const declarator = definition?.node;

  return declarator?.type === "VariableDeclarator" &&
    declarator.id.type === "Identifier" &&
    definition?.parent?.type === "VariableDeclaration" &&
    definition.parent.kind === "const"
    ? declarator.init
    : null;
}

export function constantOf(context: Context, node: ESTree.Node, depth = 0): ESTree.Node {
  if (node.type === "TSAsExpression" || node.type === "TSNonNullExpression") {
    return constantOf(context, node.expression, depth);
  }

  const value =
    node.type === "Identifier" && depth < MAX_ALIAS_DEPTH
      ? valueAt(context, node, node.name)
      : null;

  return value === null ? node : constantOf(context, value, depth + 1);
}

export const propertyOf = (node: ESTree.Node): string => {
  if (node.type === "ChainExpression") return propertyOf(node.expression);

  if (node.type !== "MemberExpression") return "";

  if (node.property.type === "Identifier" && !node.computed) return node.property.name;

  return node.property.type === "Literal" ? String(node.property.value) : "";
};
