import { globSync, readFileSync } from "node:fs";
import { dirname, join, posix } from "node:path";

import { parseSync } from "vite";

const ROOT = join(import.meta.dirname, "..");
const SCOPE = "extension/{lib,entrypoints}/**/*.ts";
export const FUNCTIONS = new Set([
  "FunctionDeclaration",
  "FunctionExpression",
  "ArrowFunctionExpression",
]);

export interface Node {
  readonly type: string;
  readonly start: number;
}

export interface Module {
  readonly path: string;
  readonly text: string;
  readonly program: Node;
  readonly values: ReadonlyMap<string, Node>;
  readonly imports: ReadonlyMap<string, Readonly<{ path: string; name: string }>>;
}

export interface Found {
  readonly module: Module;
  readonly value: Node;
}

function isNode(value: unknown): value is Node {
  return (
    typeof value === "object" &&
    value !== null &&
    "type" in value &&
    typeof value.type === "string" &&
    "start" in value
  );
}

type Value = Node | ReadonlyArray<Node> | string | boolean | null;

export function valueAt(node: Node | null, name: string): Value {
  const found: readonly [string, unknown] | undefined = Object.entries(node ?? {}).find(
    ([key]) => key === name,
  );
  const value = found?.[1];

  if (Array.isArray(value)) return value.filter((each) => isNode(each));

  return isNode(value) || typeof value === "string" || typeof value === "boolean" ? value : null;
}

export function at(node: Node | null, key: string): Node | null {
  const value = valueAt(node, key);

  return isNode(value) ? value : null;
}

export function listAt(node: Node, key: string): ReadonlyArray<Node> {
  const value = valueAt(node, key);

  return typeof value === "object" && value !== null && !isNode(value) ? value : [];
}

export function nameOf(node: Node | null): string {
  const value = valueAt(node, "name");

  return node?.type === "Identifier" && typeof value === "string" ? value : "";
}

export function childrenOf(node: Node): ReadonlyArray<Node> {
  return Object.values(node).flatMap((value: unknown) =>
    (Array.isArray(value) ? value : [value]).filter((each) => isNode(each)),
  );
}

export function nodesIn(node: Node): ReadonlyArray<Node> {
  return [node, ...childrenOf(node).flatMap((child) => nodesIn(child))];
}

function sourceOf(statement: Node, from: string): string | null {
  const source = valueAt(at(statement, "source"), "value");

  return typeof source === "string" && source.startsWith(".")
    ? posix.join(dirname(from), source)
    : null;
}

function importsOf(program: Node, from: string): Module["imports"] {
  return new Map(
    listAt(program, "body").flatMap((statement) => {
      const path =
        statement.type === "ImportDeclaration" && valueAt(statement, "importKind") !== "type"
          ? sourceOf(statement, from)
          : null;

      return path === null
        ? []
        : listAt(statement, "specifiers").map(
            (each) =>
              [nameOf(at(each, "local")), { path, name: nameOf(at(each, "imported")) }] as const,
          );
    }),
  );
}

function valuesOf(program: Node): Module["values"] {
  return new Map(
    listAt(program, "body").flatMap((statement) => {
      const declared = at(statement, "declaration") ?? statement;

      if (declared.type === "FunctionDeclaration") {
        return [[nameOf(at(declared, "id")), declared] as const];
      }

      return declared.type === "VariableDeclaration"
        ? listAt(declared, "declarations").flatMap((each) => {
            const init = at(each, "init");

            return init === null ? [] : [[nameOf(at(each, "id")), init] as const];
          })
        : [];
    }),
  );
}

export function moduleAt(path: string): Module {
  const text = readFileSync(join(ROOT, path), "utf8");
  const { errors, program } = parseSync(path, text);

  if (errors.length > 0 || !isNode(program)) throw new Error(`${path} does not parse`);

  return { path, text, program, values: valuesOf(program), imports: importsOf(program, path) };
}

export const modules = new Map(
  globSync(SCOPE, { cwd: ROOT })
    .filter((path) => !path.endsWith(".d.ts"))
    .map((path) => [path, moduleAt(path)]),
);

export function resolved(module: Module, name: string): Found | null {
  const value = module.values.get(name);

  if (value !== undefined) return { module, value };

  const imported = module.imports.get(name);
  const target = modules.get(imported?.path ?? "");

  return imported === undefined || target === undefined ? null : resolved(target, imported.name);
}

export function paramNames(fn: Node): ReadonlySet<string> {
  return new Set(
    listAt(fn, "params").flatMap((param) =>
      nodesIn(param).flatMap((node) => (node.type === "Identifier" ? [nameOf(node)] : [])),
    ),
  );
}

export function lineOf(module: Module, node: Node): number {
  return module.text.slice(0, node.start).split("\n").length;
}

export function referencesIn(node: Node, inCallbacks: boolean): ReadonlyArray<Node> {
  const below = childrenOf(node).filter(
    (child) =>
      (inCallbacks || !FUNCTIONS.has(child.type)) &&
      !(node.type === "MemberExpression" && child === at(node, "property")) &&
      !(node.type === "Property" && child === at(node, "key")),
  );

  return [node, ...below.flatMap((child) => referencesIn(child, inCallbacks))];
}

export function usedFrom(
  start: Found,
  inCallbacks: boolean,
  without: ReadonlySet<Node> = new Set(),
): ReadonlyMap<Node, Module> {
  const used = new Map<Node, Module>([[start.value, start.module]]);

  for (const [value, module] of used) {
    for (const node of referencesIn(value, inCallbacks)) {
      const found = node.type === "Identifier" ? resolved(module, nameOf(node)) : null;

      if (
        found !== null &&
        FUNCTIONS.has(found.value.type) &&
        !used.has(found.value) &&
        !without.has(found.value)
      ) {
        used.set(found.value, found.module);
      }
    }
  }

  return used;
}
