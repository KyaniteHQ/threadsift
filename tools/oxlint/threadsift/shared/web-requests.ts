import { readFileSync, statSync } from "node:fs";
import { dirname, resolve } from "node:path";

import type { Context, Definition, ESTree } from "@oxlint/plugins";

import { calledAs, definitionOf, originalName } from "./bindings.ts";
import { valueOf } from "./browser-names.ts";
import { bodyNodes, calledName, isFunction, memberName, ownNodes } from "./node-walk.ts";
import type { FunctionNode, Node } from "./node-walk.ts";

export type Request = "read" | "write";

interface Module {
  readonly mtimeMs: number;
  readonly functions: ReadonlyMap<string, string>;
  readonly inner: ReadonlyMap<string, string>;
  readonly imports: ReadonlyMap<string, Readonly<{ name: string; file: string }>>;
}

const MAX_CALL_DEPTH = 5;

const FUNCTION = /^(?:export )?(?:async )?function\*? (\w+)/gmu;

const CONSTANT = /^(?:export )?const (\w+|\{[^}]*\})(?::[^=]*)? = /gmu;

const NAMED_IMPORT = /import\s+\{([^}]*)\}\s+from\s+"(\.[^"]+)"/gu;

const WRITES = /\b(?:post|put|patch|del)\(|"(?:POST|PUT|PATCH|DELETE)"/u;

const READS = /"GET"\s*[,)]/u;

const CALLS = /(?<![.\w])(\w+)(?:<[^()]*>)?\(/gu;

const SENDS = /(?<![.\w])fetch\(/u;

const GIVEN_METHOD = /\b(?:method|verb)\b/u;

const INNER =
  /^(?<indent> +)(?:const (?<constant>\w+)(?::[^=]*)? = |(?:async )?function (?<named>\w+))/gmu;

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

function innerFunctionsOf(text: string): Map<string, string> {
  const functions = new Map<string, string>();

  for (const match of text.matchAll(INNER)) {
    const { indent = "", constant, named } = match.groups ?? {};
    const rest = text.slice(match.index + match[0].length);
    const [firstLine = ""] = rest.split("\n", 1);
    const closes = /[({]$/u.test(firstLine) ? new RegExp(`\\n${indent}[)}\\]]`, "u") : /\n/u;

    functions.set(constant ?? named ?? "", upTo(rest, closes));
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
    inner: innerFunctionsOf(text),
    imports: importsOf(file, text),
  };

  modules.set(file, read);

  return read;
}

function calledIn(found: Module, body: string): ReadonlySet<string> {
  return new Set(
    [...body.matchAll(CALLS)].flatMap(([, called = ""]) =>
      found.functions.has(called) || found.inner.has(called) || found.imports.has(called)
        ? [called]
        : [],
    ),
  );
}

export function mentions(
  file: string,
  name: string,
  wanted: RegExp,
  seen: ReadonlySet<string> = new Set(),
): boolean {
  const key = `${file}#${name}`;
  const found = seen.has(key) || seen.size > MAX_CALL_DEPTH ? null : moduleAt(file);

  if (found === null) return false;

  const body = found.functions.get(name) ?? found.inner.get(name);
  const path = new Set([...seen, key]);

  if (body === undefined) {
    const imported = found.imports.get(name);

    return imported !== undefined && mentions(imported.file, imported.name, wanted, path);
  }

  return (
    wanted.test(body) ||
    [...calledIn(found, body)].some((called) => mentions(file, called, wanted, path))
  );
}

const ANSWERS_NOTHING = /^\([^{]*\): Promise<void> \{/u;

export function answersNothing(file: string, name: string): boolean {
  return ANSWERS_NOTHING.test(moduleAt(file)?.functions.get(name) ?? "");
}

function requestThrough(
  file: string,
  name: string,
  seen: ReadonlySet<string> = new Set(),
): Request | null {
  const key = `${file}#${name}`;
  const found = seen.has(key) || seen.size > MAX_CALL_DEPTH ? null : moduleAt(file);

  if (found === null) return null;

  const body = found.functions.get(name) ?? found.inner.get(name);
  const path = new Set([...seen, key]);

  if (body === undefined) {
    const imported = found.imports.get(name);

    return imported === undefined ? null : requestThrough(imported.file, imported.name, path);
  }

  if (WRITES.test(body)) return "write";

  if (READS.test(body)) return "read";

  if (SENDS.test(body)) return GIVEN_METHOD.test(body) ? null : "read";

  const calls = new Set(
    [...calledIn(found, body)].map((called) => requestThrough(file, called, path)),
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

const HOOK = /^use[A-Z]/u;

function wrappedFunction(node: Node | null): FunctionNode | null {
  if (node === null) return null;

  if (isFunction(node)) return node;

  const [given] = node.type === "CallExpression" ? node.arguments : [];

  return node.type === "CallExpression" &&
    HOOK.test(calledName(node) ?? "") &&
    given !== undefined &&
    isFunction(given)
    ? given
    : null;
}

export function localFunction(context: Context, callee: Node): FunctionNode | null {
  if (isFunction(callee)) return callee;

  const definition = callee.type === "Identifier" ? definitionOf(context, callee) : null;

  if (definition === null || definition.type === "Parameter") return null;

  const { node } = definition;

  if (node.type === "FunctionDeclaration") return node;

  return node.type === "VariableDeclarator" && node.id.type === "Identifier"
    ? wrappedFunction(node.init)
    : null;
}

export function madeByHook(context: Context, callee: Node): ESTree.CallExpression | null {
  const source = valueOf(context, callee);

  return source.type === "CallExpression" && HOOK.test(calledAs(context, source)) ? source : null;
}

function hookOf(context: Context, callee: Node): ESTree.CallExpression | null {
  if (callee.type === "MemberExpression") {
    const object = valueOf(context, callee.object);

    return object.type === "CallExpression" && HOOK.test(calledName(object) ?? "") ? object : null;
  }

  const holder = callee.type === "Identifier" ? definitionOf(context, callee)?.node : undefined;

  return holder?.type === "VariableDeclarator" &&
    holder.id.type === "ObjectPattern" &&
    holder.init?.type === "CallExpression"
    ? holder.init
    : null;
}

function madeAt(context: Context, callee: Node): Readonly<{ name: string; file: string }> | null {
  const maker = madeByHook(context, callee);
  const hook = maker ?? hookOf(context, callee);

  if (hook?.callee.type !== "Identifier") return null;

  const imported = importedFrom(context, definitionOf(context, hook.callee));
  const file = imported?.file ?? context.filename;

  if (maker !== null) return { file, name: imported?.name ?? originalName(context, hook.callee) };

  return {
    file,
    name: callee.type === "Identifier" ? originalName(context, callee) : (memberName(callee) ?? ""),
  };
}

function requestOfMember(context: Context, callee: Node): Request | null {
  const made = madeAt(context, callee);

  return made === null ? null : requestThrough(made.file, made.name);
}

const GUARDED =
  /\b(?:guard|run)\(|if \([^\n]*(?:\.current\b|\bopen\w*\(|busy|pending|running|sending)[^\n]*\) \{?\s*return/u;

export function callsGuarded(context: Context, callee: Node): boolean {
  const made = madeAt(context, callee);

  return made !== null && mentions(made.file, made.name, GUARDED);
}

function requestOfFunction(
  context: Context,
  callee: Node,
  seen: ReadonlySet<Node>,
): Request | null {
  const imported =
    callee.type === "Identifier" ? importedFrom(context, definitionOf(context, callee)) : null;

  if (imported !== null) return requestThrough(imported.file, imported.name);

  const local = localFunction(context, callee);

  if (local === null) return requestOfMember(context, callee);

  if (seen.has(local) || seen.size > MAX_CALL_DEPTH) return null;

  const kinds = new Set(
    bodyNodes(local).map((node) =>
      node.type === "CallExpression" ? requestOf(context, node, new Set([...seen, local])) : null,
    ),
  );

  if (kinds.has("write")) return "write";

  return kinds.has("read") ? "read" : null;
}

const METHODS: ReadonlyMap<unknown, Request> = new Map([
  ["GET", "read"],
  ["POST", "write"],
  ["PUT", "write"],
  ["PATCH", "write"],
  ["DELETE", "write"],
]);

function requestOfArgument(context: Context, given: Node, seen: ReadonlySet<Node>): Request | null {
  if (given.type === "Literal") return METHODS.get(given.value) ?? null;

  if (given.type === "CallExpression") return requestOf(context, given, seen);

  const source = valueOf(context, given);

  if (source !== given && source.type === "CallExpression") return requestOf(context, source, seen);

  return given.type === "Identifier" && importedFrom(context, definitionOf(context, given)) !== null
    ? requestOfFunction(context, given, seen)
    : null;
}

export function requestOf(
  context: Context,
  call: ESTree.CallExpression,
  seen: ReadonlySet<Node> = new Set(),
): Request | null {
  const own = requestOfFunction(context, call.callee, seen);

  if (own !== null || call.callee.type !== "Identifier" || HOOK.test(call.callee.name)) return own;

  if (importedFrom(context, definitionOf(context, call.callee)) === null) return null;

  const given = new Set(
    call.arguments.map((argument) => requestOfArgument(context, argument, seen)),
  );

  if (given.has("write")) return "write";

  return given.has("read") ? "read" : null;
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
