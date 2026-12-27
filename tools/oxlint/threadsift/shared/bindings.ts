import { dirname, posix, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

import type { Context, Definition, ESTree, Scope } from "@oxlint/plugins";

export type Trusted = ReadonlyMap<string, ReadonlySet<string>>;

const MAX_ALIAS_DEPTH = 4;

export const REPOSITORY_ROOT = fileURLToPath(new URL("../../../../", import.meta.url));

export function repositoryPath(file: string): string {
  return relative(REPOSITORY_ROOT, file).split(sep).join(posix.sep);
}

export function definitionOf(
  context: Context,
  identifier: ESTree.Node & { readonly name: string },
): Definition | null {
  let scope: Scope | null = context.sourceCode.getScope(identifier);

  while (scope !== null) {
    const variable = scope.set.get(identifier.name);

    if (variable !== undefined) return variable.defs[0] ?? null;

    scope = scope.upper;
  }

  return null;
}

const WRAPPERS: ReadonlySet<string> = new Set([
  "TSAsExpression",
  "TSNonNullExpression",
  "TSSatisfiesExpression",
]);

export function resolved(context: Context, node: ESTree.Node, depth = 0): ESTree.Node {
  if (WRAPPERS.has(node.type) && "expression" in node && typeof node.expression === "object") {
    return resolved(context, node.expression, depth);
  }

  if (node.type !== "Identifier" || depth > MAX_ALIAS_DEPTH) return node;

  const definition = definitionOf(context, node);

  if (definition?.type === "FunctionName") return definition.node;

  const { node: declared, parent } = definition ?? { node: null, parent: null };

  return declared?.type === "VariableDeclarator" &&
    declared.id.type === "Identifier" &&
    declared.init !== null &&
    parent?.type === "VariableDeclaration" &&
    parent.kind === "const"
    ? resolved(context, declared.init, depth + 1)
    : node;
}

export function isParameter(context: Context, node: ESTree.Node): boolean {
  return node.type === "Identifier" && definitionOf(context, node)?.type === "Parameter";
}

export function importedFrom(
  context: Context,
  callee: ESTree.Node,
  modules: ReadonlySet<string>,
): string | null {
  const local = callee.type === "MemberExpression" ? callee.object : callee;

  if (local.type !== "Identifier") return null;

  const { node, parent } = definitionOf(context, local) ?? { node: null, parent: null };

  if (parent?.type !== "ImportDeclaration" || !modules.has(parent.source.value)) return null;

  if (callee.type === "MemberExpression") {
    return callee.property.type === "Identifier" ? callee.property.name : null;
  }

  return node?.type === "ImportSpecifier" && node.imported.type === "Identifier"
    ? node.imported.name
    : null;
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

export function isTrusted(
  context: Context,
  trusted: Trusted,
  callee: ESTree.IdentifierReference,
): boolean {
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
