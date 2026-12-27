import { readFileSync, statSync } from "node:fs";
import { dirname, resolve } from "node:path";

import type { Context, Definition, ESTree } from "@oxlint/plugins";

import { definitionOf } from "./bindings.ts";
import { valueOf } from "./browser-names.ts";
import { bodyNodes, calledName, isFunction, memberName, ownNodes } from "./node-walk.ts";
import type { FunctionNode, Node } from "./node-walk.ts";

export type Request = "read" | "write";

interface Module {
  readonly mtimeMs: number;
  readonly functions: ReadonlyMap<string, string>;
  readonly imports: ReadonlyMap<string, Readonly<{ name: string; file: string }>>;
  readonly sends: boolean;
}

const MAX_CALL_DEPTH = 5;

const FUNCTION = /^(?:export )?(?:async )?function\*? (\w+)/gmu;

const CONSTANT = /^(?:export )?const (\w+|\{[^}]*\})(?::[^=]*)? = /gmu;

const NAMED_IMPORT = /import\s+\{([^}]*)\}\s+from\s+"(\.[^"]+)"/gu;

const WRITES = /\b(?:post|put|patch|del)\(|"(?:POST|PUT|PATCH|DELETE)"/u;

const READS = /"GET"/u;

const CALLS = /(?<![.\w])(\w+)(?:<[^()]*>)?\(/gu;

const SENDS = /(?<![.\w])fetch\(/u;

const modules = new Map<string, Module>();

function upTo(text: string, end: RegExp): string {
  const at = text.search(end);

  return at === -1 ? text : text.slice(0, at);
}

function functionsOf(text: string): Map<string, string> {
  const functions = new Map<string, string>();

  for (const match of text.matchAll(FUNCTION)) {
    const [head, name = ""] = match;

    functions.set(name, upTo(text.slice(match.index + head.length), /\n\}\n/u));
  }

  for (const match of text.matchAll(CONSTANT)) {
    const [head, names = ""] = match;
    const rest = text.slice(match.index + head.length);
    const [firstLine = ""] = rest.split("\n", 1);
    const body = upTo(rest, firstLine.endsWith("{") ? /\n\}.*\n/u : /;\n/u);

    for (const each of names.replaceAll(/[{}]/gu, "").split(",")) {
      const local = each.split(":").at(-1)?.trim() ?? "";

      if (local !== "") functions.set(local, body);
    }
  }

  return functions;
}

function importsOf(file: string, text: string): Module["imports"] {
  const imports = new Map<string, Readonly<{ name: string; file: string }>>();

  for (const [, names = "", from = ""] of text.matchAll(NAMED_IMPORT)) {
    for (const each of names.split(",")) {
      const [name = "", local = name] = each.trim().split(/\s+as\s+/u);

      if (name !== "" && !name.startsWith("type ")) {
        imports.set(local, { name, file: resolve(dirname(file), from) });
      }
    }
  }

  return imports;
}

function moduleAt(file: string): Module | null {
  const mtimeMs = statSync(file, { throwIfNoEntry: false })?.mtimeMs;

  if (mtimeMs === undefined) return null;

  const known = modules.get(file);

  if (known?.mtimeMs === mtimeMs) return known;

  const text = readFileSync(file, "utf8");

  const read = {
    mtimeMs,
    functions: functionsOf(text),
    imports: importsOf(file, text),
    sends: SENDS.test(text),
  };

  modules.set(file, read);

  return read;
}

export function functionText(file: string, name: string): string | null {
  return moduleAt(file)?.functions.get(name) ?? null;
}

function requestThrough(
  file: string,
  name: string,
  seen: ReadonlySet<string> = new Set(),
): Request | null {
  const key = `${file}#${name}`;
  const found = seen.has(key) || seen.size > MAX_CALL_DEPTH ? null : moduleAt(file);

  if (found === null || found.sends) return null;

  const body = found.functions.get(name);
  const path = new Set([...seen, key]);

  if (body === undefined) {
    const imported = found.imports.get(name);

    return imported === undefined ? null : requestThrough(imported.file, imported.name, path);
  }

  if (WRITES.test(body)) return "write";

  if (READS.test(body)) return "read";

  const calls = new Set(
    [...body.matchAll(CALLS)].map(([, called = ""]) =>
      found.functions.has(called) || found.imports.has(called)
        ? requestThrough(file, called, path)
        : null,
    ),
  );

  if (calls.has("write")) return "write";

  return calls.has("read") ? "read" : null;
}

export function importedFrom(
  context: Context,
  definition: Definition | null,
): Readonly<{ name: string; file: string }> | null {
  if (definition?.type !== "ImportBinding") return null;

  const { node, parent } = definition;

  if (node.type !== "ImportSpecifier" || parent?.type !== "ImportDeclaration") return null;

  const from = parent.source.value;

  return from.startsWith(".") && node.imported.type === "Identifier"
    ? { name: node.imported.name, file: resolve(dirname(context.filename), from) }
    : null;
}

export function requestOf(context: Context, { callee }: ESTree.CallExpression): Request | null {
  if (callee.type !== "Identifier") return null;

  const definition = definitionOf(context, callee);
  const imported = importedFrom(context, definition);

  if (imported !== null) return requestThrough(imported.file, imported.name);

  const outside = definition?.parent?.parent?.type;

  return definition?.type === "FunctionName" ||
    outside === "Program" ||
    outside === "ExportNamedDeclaration"
    ? requestThrough(context.filename, callee.name)
    : null;
}

export function requestIn(
  context: Context,
  node: Node,
  kind: Request,
): ESTree.CallExpression | null {
  const source = valueOf(context, node);

  for (const each of isFunction(source) ? bodyNodes(source) : ownNodes(source)) {
    if (each.type === "CallExpression" && requestOf(context, each) === kind) return each;
  }

  return null;
}

const SETTLERS = new Set(["then", "catch", "finally"]);

export function settledCall(
  expression: Node,
): Readonly<{ call: ESTree.CallExpression | null; caught: boolean }> {
  if (expression.type !== "CallExpression") return { call: null, caught: false };

  const name = calledName(expression) ?? "";
  const { callee } = expression;

  if (callee.type !== "MemberExpression" || !SETTLERS.has(name)) {
    return { call: expression, caught: false };
  }

  const inner = settledCall(callee.object);
  const handles = name === "catch" || (name === "then" && expression.arguments.length > 1);

  return { call: inner.call, caught: inner.caught || handles };
}

export function isFloating(call: Node): boolean {
  const { parent } = call;

  if (parent?.type === "UnaryExpression") return parent.operator === "void";

  if (parent?.type === "ExpressionStatement") return true;

  return (
    parent?.type === "MemberExpression" &&
    SETTLERS.has(memberName(parent) ?? "") &&
    parent.parent.type === "CallExpression" &&
    isFloating(parent.parent)
  );
}

export function localFunction(context: Context, callee: Node): FunctionNode | null {
  const definition = callee.type === "Identifier" ? definitionOf(context, callee) : null;

  if (definition === null || definition.type === "Parameter") return null;

  const { node } = definition;

  if (node.type === "FunctionDeclaration") return node;

  return node.type === "VariableDeclarator" && node.init !== null && isFunction(node.init)
    ? node.init
    : null;
}
