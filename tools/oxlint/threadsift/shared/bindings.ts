import { dirname, posix, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

import type { Context, Definition, ESTree, Scope } from "@oxlint/plugins";

export type Trusted = ReadonlyMap<string, ReadonlySet<string>>;

export type Name = Extract<ESTree.Node, { readonly type: "Identifier" }>;

const MAX_ALIAS_DEPTH = 4;

export const REPOSITORY_ROOT = fileURLToPath(new URL("../../../../", import.meta.url));

export function repositoryPath(file: string): string {
  return relative(REPOSITORY_ROOT, file).split(sep).join(posix.sep);
}

export function definitionOf(context: Context, identifier: Name): Definition | null {
  let scope: Scope | null = context.sourceCode.getScope(identifier);

  while (scope !== null) {
    const variable = scope.set.get(identifier.name);

    if (variable !== undefined) return variable.defs[0] ?? null;

    scope = scope.upper;
  }

  return null;
}

function keyTaken(pattern: ESTree.Node, local: string): string | null {
  if (pattern.type !== "ObjectPattern") return null;

  for (const property of pattern.properties) {
    if (property.type !== "Property" || property.key.type !== "Identifier") continue;

    const value =
      property.value.type === "AssignmentPattern" ? property.value.left : property.value;

    if (value.type === "Identifier" && value.name === local) return property.key.name;
  }

  return null;
}

export function originalName(
  context: Context,
  identifier: Extract<ESTree.Node, { type: "Identifier" }>,
): string {
  const { name } = identifier;
  const node = definitionOf(context, identifier)?.node;

  if (node?.type === "ImportSpecifier") {
    return node.imported.type === "Identifier" ? node.imported.name : name;
  }

  if (node?.type === "VariableDeclarator") return keyTaken(node.id, name) ?? name;

  if (node === undefined || !("params" in node) || !Array.isArray(node.params)) return name;

  const patterns: ReadonlyArray<ESTree.Node> = node.params;

  for (const pattern of patterns) {
    const key = keyTaken(pattern.type === "AssignmentPattern" ? pattern.left : pattern, name);

    if (key !== null) return key;
  }

  return name;
}

export function calledAs(context: Context, { callee }: ESTree.CallExpression): string {
  if (callee.type === "Identifier") return originalName(context, callee);

  return callee.type === "MemberExpression" &&
    !callee.computed &&
    callee.property.type === "Identifier"
    ? callee.property.name
    : "";
}

export function caughtBy(
  context: Context,
  thrown: ESTree.Expression,
  depth = 0,
): ESTree.CatchClause | null {
  if (thrown.type !== "Identifier" || depth > MAX_ALIAS_DEPTH) return null;

  const definition = definitionOf(context, thrown);

  if (definition === null) return null;

  const { node, parent } = definition;

  if (definition.type === "CatchClause") return node.type === "CatchClause" ? node : null;

  const aliasing =
    definition.type === "Variable" &&
    node.type === "VariableDeclarator" &&
    parent?.type === "VariableDeclaration" &&
    parent.kind === "const";

  return aliasing && node.init !== null ? caughtBy(context, node.init, depth + 1) : null;
}

export function isTrusted(context: Context, trusted: Trusted, callee: Name): boolean {
  const definition = definitionOf(context, callee);

  if (definition?.type === "FunctionName") {
    return trusted.get(repositoryPath(context.filename))?.has(callee.name) === true;
  }

  if (definition?.type !== "ImportBinding") return false;

  const { node, parent } = definition;

  if (node.type !== "ImportSpecifier" || parent?.type !== "ImportDeclaration") return false;

  const from = parent.source.value;

  if (!from.startsWith(".") || node.imported.type !== "Identifier") return false;

  const module = repositoryPath(resolve(dirname(context.filename), from));

  return trusted.get(module)?.has(node.imported.name) === true;
}

export function undeclaredNames(
  program: ESTree.Program,
  names: ReadonlySet<string> | undefined,
): Array<string> {
  const declared = new Set(
    program.body.flatMap((statement) => {
      const declaration =
        statement.type === "ExportNamedDeclaration" ? statement.declaration : statement;

      return declaration?.type === "FunctionDeclaration" && declaration.id !== null
        ? [declaration.id.name]
        : [];
    }),
  );

  return [...(names ?? [])].filter((name) => !declared.has(name));
}
