import { readFileSync, statSync } from "node:fs";
import { dirname, posix, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

import type { Context, Definition, ESTree, Scope, Variable } from "@oxlint/plugins";

import { calledMethod, CLASSES, enclosing, keyOf, propertyOf, someWithin } from "./tree.ts";

export type Trusted = ReadonlyMap<string, ReadonlySet<string>>;

export type Name = Extract<ESTree.Node, { readonly type: "Identifier" }>;

const MAX_ALIAS_DEPTH = 4;

export const REPOSITORY_ROOT = fileURLToPath(new URL("../../../../", import.meta.url));

export function repositoryPath(file: string): string {
  return relative(REPOSITORY_ROOT, file).split(sep).join(posix.sep);
}

export function variableOf(context: Context, identifier: ESTree.Node): Variable | null {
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

function isReference(node: ESTree.Node): boolean {
  const { parent } = node;

  if (parent?.type === "MemberExpression") return parent.object === node || parent.computed;

  return !(
    parent !== null &&
    "key" in parent &&
    parent.key === node &&
    "computed" in parent &&
    !parent.computed &&
    !("shorthand" in parent && parent.shorthand)
  );
}

export function refersTo(context: Context, node: ESTree.Node, declared: ESTree.Node): boolean {
  return someWithin(
    node,
    (inner) =>
      inner.type === "Identifier" &&
      isReference(inner) &&
      definitionOf(context, inner)?.name === declared,
  );
}

export function functionOf(context: Context, callee: ESTree.Node): ESTree.Node | null {
  if (callee.type !== "MemberExpression") {
    const found = resolved(context, callee);

    return "params" in found ? found : null;
  }

  if (callee.object.type !== "ThisExpression") return null;

  const body = enclosing(callee, CLASSES);

  const member =
    body?.type === "ClassBody"
      ? body.body.find((each) => keyOf(each) === propertyOf(callee))
      : undefined;

  if (member === undefined || !("value" in member)) return null;

  return member.value !== null && "params" in member.value ? member.value : null;
}

const sources = new Map<string, Readonly<{ mtimeMs: number; text: string }>>();

function sourceOf(module: string): string {
  const mtimeMs = statSync(module, { throwIfNoEntry: false })?.mtimeMs;

  if (mtimeMs === undefined) return "";

  const known = sources.get(module);

  if (known?.mtimeMs === mtimeMs) return known.text;

  const text = readFileSync(module, "utf8");

  sources.set(module, { mtimeMs, text });

  return text;
}

export function importedModule(context: Context, name: ESTree.Node): string {
  const from = variableOf(context, name)?.defs[0]?.parent;

  return from?.type === "ImportDeclaration" && from.source.value.startsWith(".")
    ? sourceOf(resolve(dirname(context.filename), from.source.value))
    : "";
}

function importedReturnsPromise(context: Context, callee: ESTree.Node): boolean {
  const node = variableOf(context, callee)?.defs[0]?.node;

  if (node?.type !== "ImportSpecifier" || node.imported.type !== "Identifier") return false;

  const { name } = node.imported;

  return new RegExp(
    String.raw`export (?:async function ${name}\b|const ${name} = async\b|function ${name}\b[^{]*?\): Promise<)`,
    "u",
  ).test(importedModule(context, callee));
}

function returnsPromise(context: Context, callee: ESTree.Node): boolean {
  const local = functionOf(context, callee);

  if (local === null) return importedReturnsPromise(context, callee);

  return (
    ("async" in local && local.async && !("generator" in local && local.generator)) ||
    ("returnType" in local &&
      local.returnType !== null &&
      local.returnType !== undefined &&
      someWithin(
        local.returnType.typeAnnotation,
        (inner) =>
          inner.type === "TSTypeReference" &&
          inner.typeName.type === "Identifier" &&
          inner.typeName.name === "Promise",
      ))
  );
}

export function isPromise(context: Context, value: ESTree.Node): boolean {
  if (value.type === "ImportExpression") return true;

  if (value.type === "NewExpression") {
    return value.callee.type === "Identifier" && value.callee.name === "Promise";
  }

  if (value.type !== "CallExpression") return false;

  return (
    ["then", "catch", "finally"].includes(calledMethod(value) ?? "") ||
    (value.callee.type === "Identifier" && value.callee.name === "fetch") ||
    returnsPromise(context, value.callee)
  );
}
