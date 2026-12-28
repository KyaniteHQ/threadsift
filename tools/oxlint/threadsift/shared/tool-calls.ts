import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

import type { Context, ESTree } from "@oxlint/plugins";

import { definitionOf } from "./bindings.ts";
import { calledMethod, enclosing, FUNCTIONS, propertyOf, someWithin } from "./tree.ts";

type Node = ESTree.Node;
type Name = Extract<Node, { type: "Identifier" }>;
type Call = ESTree.CallExpression;

const MAX_CALL_DEPTH = 3;
const MAX_NAME_DEPTH = 4;
const CHILD_PROCESS: ReadonlySet<string> = new Set(["node:child_process"]);
const STARTS_TIMER = /\bsetTimeout\(/u;
const REJECTS = /\b(?:race|reject)\(|\bthrow\b/u;
const PAUSES: ReadonlySet<string> = new Set(["node:timers/promises"]);
const PAUSE_ALIAS = /\bsetTimeout as (\w+)[^;\n]*from "node:timers\/promises"/u;
const WHOLE_MODULES: ReadonlySet<string> = new Set([
  "ImportDefaultSpecifier",
  "ImportNamespaceSpecifier",
]);

export function unwrapped(node: Node): Node {
  if (node.type === "AwaitExpression") return unwrapped(node.argument);

  return node.type === "ChainExpression" ||
    node.type === "ParenthesizedExpression" ||
    node.type === "TSAsExpression" ||
    node.type === "TSNonNullExpression" ||
    node.type === "TSSatisfiesExpression"
    ? unwrapped(node.expression)
    : node;
}

export function initOf(context: Context, name: Name): Node | null {
  const definition = definitionOf(context, name);

  return definition?.node.type === "VariableDeclarator" && definition.node.id.type === "Identifier"
    ? definition.node.init
    : null;
}

export function sourceOf(context: Context, node: Node, depth = MAX_NAME_DEPTH): Node {
  const bare = unwrapped(node);
  const init = bare.type === "Identifier" && depth > 0 ? initOf(context, bare) : null;

  return init === null ? bare : sourceOf(context, init, depth - 1);
}

export function isGlobalCall(context: Context, call: Call, name: string): boolean {
  const { callee } = call;

  if (callee.type === "Identifier") {
    return callee.name === name && definitionOf(context, callee) === null;
  }

  return (
    propertyOf(callee) === name &&
    callee.type === "MemberExpression" &&
    callee.object.type === "Identifier" &&
    callee.object.name === "globalThis"
  );
}

function importedName(context: Context, callee: Node, modules: ReadonlySet<string>): string | null {
  const member = callee.type === "MemberExpression" ? callee : null;
  const name = member?.object ?? callee;

  if (name.type !== "Identifier") return null;

  const definition = definitionOf(context, name);

  if (definition?.parent?.type !== "ImportDeclaration") return null;
  if (!modules.has(definition.parent.source.value)) return null;
  if (member !== null) return WHOLE_MODULES.has(definition.node.type) ? propertyOf(member) : null;

  return definition.node.type === "ImportSpecifier" &&
    definition.node.imported.type === "Identifier"
    ? definition.node.imported.name
    : null;
}

export function importedCall(
  context: Context,
  call: Call,
  modules: ReadonlySet<string>,
): string | null {
  const direct = importedName(context, call.callee, modules);

  if (direct !== null || call.callee.type !== "Identifier") return direct;

  const made = sourceOf(context, call.callee);
  const [wrapped] = made.type === "CallExpression" ? made.arguments : [];

  return made.type === "CallExpression" &&
    wrapped !== undefined &&
    made.callee.type === "Identifier" &&
    made.callee.name === "promisify"
    ? importedName(context, wrapped, modules)
    : null;
}

export const childCall = (context: Context, call: Call): string | null =>
  importedCall(context, call, CHILD_PROCESS);

export function valueIn(context: Context, value: Node | undefined, key: string): Node | null {
  if (value === undefined) return null;

  const object = sourceOf(context, value);

  if (object.type !== "ObjectExpression") return null;

  for (const property of object.properties.toReversed()) {
    if (property.type === "SpreadElement") {
      const spread = valueIn(context, property.argument, key);

      if (spread !== null) return spread;
    } else if (
      (property.key.type === "Identifier" && property.key.name === key) ||
      (property.key.type === "Literal" && property.key.value === key)
    ) {
      return property.value;
    }
  }

  return null;
}

export function bodyOf(context: Context, callee: Node): Node | null {
  if (FUNCTIONS.has(callee.type)) return callee;
  if (callee.type !== "Identifier") return null;

  const definition = definitionOf(context, callee);

  if (definition?.type === "FunctionName") return definition.node;

  const init = initOf(context, callee);

  return init !== null && FUNCTIONS.has(init.type) ? init : null;
}

export function reaches(
  context: Context,
  start: Node,
  matches: (call: Call) => boolean,
  depth = MAX_CALL_DEPTH,
): boolean {
  return someWithin(start, (inner) => {
    if (inner.type !== "CallExpression") return false;
    if (matches(inner)) return true;
    if (depth === 0 || inner.callee.type !== "Identifier") return false;

    const body = bodyOf(context, inner.callee);

    return body !== null && body !== start && reaches(context, body, matches, depth - 1);
  });
}

const isTimer = (context: Context, call: Call): boolean =>
  isGlobalCall(context, call, "setTimeout") ||
  importedCall(context, call, new Set(["node:timers"])) === "setTimeout";

interface Timer {
  readonly start: Call;
  readonly body: Node;
}

export function timersOf(context: Context, scope: Node = context.sourceCode.ast): Array<Timer> {
  const timers: Array<Timer> = [];

  someWithin(scope, (inner) => {
    if (inner.type !== "CallExpression" || !isTimer(context, inner)) return false;

    const [run] = inner.arguments;
    const body = run === undefined ? null : bodyOf(context, run);

    if (body !== null) timers.push({ start: inner, body });

    return false;
  });

  return timers;
}

export const timerReaches = (context: Context, matches: (call: Call) => boolean): boolean =>
  timersOf(context).some(({ body }) => reaches(context, body, matches));

export function bindingOf(context: Context, node: Node | null | undefined): string | null {
  const bare = node === null || node === undefined ? null : unwrapped(node);

  if (bare?.type !== "Identifier") return null;

  const definition = definitionOf(context, bare);

  return definition === null ? bare.name : `${bare.name} ${String(definition.name.range[0])}`;
}

export function isParameter(context: Context, node: Node | null): boolean {
  return node?.type === "Identifier" && definitionOf(context, node)?.type === "Parameter";
}

export function receiverNode(call: Call): Node | null {
  return call.callee.type === "MemberExpression" ? unwrapped(call.callee.object) : null;
}

export function holderOf(call: Node): Name | null {
  const parent = call.parent;

  if (parent === null) return null;
  if (parent.type === "VariableDeclarator") {
    return parent.id.type === "Identifier" ? parent.id : null;
  }
  if (parent.type === "AssignmentExpression") {
    return parent.left.type === "Identifier" ? parent.left : null;
  }

  return parent.type === "AwaitExpression" ||
    parent.type === "TSAsExpression" ||
    parent.type === "TSNonNullExpression"
    ? holderOf(parent)
    : null;
}

const nameOf = (run: Node): Node | null =>
  run.type === "FunctionDeclaration" || run.type === "FunctionExpression"
    ? (run.id ?? holderOf(run))
    : holderOf(run);

export function runsUnder(
  context: Context,
  start: Node,
  work: Node,
  depth = MAX_CALL_DEPTH,
): boolean {
  const { ast } = context.sourceCode;
  const from = enclosing(start, FUNCTIONS);
  const isFrom = (scope: Node | null): boolean =>
    scope === null || from === null ? scope === from : isSame(scope, from);

  if (isFrom(enclosing(work, FUNCTIONS))) return true;
  if (
    from !== null &&
    reaches(context, enclosing(work, FUNCTIONS) ?? ast, (call) => {
      const body = bodyOf(context, call.callee);

      return body !== null && isSame(body, from);
    })
  ) {
    return true;
  }

  for (let run = enclosing(work, FUNCTIONS); run !== null; run = enclosing(run, FUNCTIONS)) {
    const own = run;
    const name = bindingOf(context, nameOf(own));

    if (isFrom(own)) return true;
    if (name === null) continue;

    return (
      depth > 0 &&
      someWithin(
        ast,
        (inner) =>
          inner.type === "Identifier" &&
          (inner.range[0] < own.range[0] || inner.range[0] > own.range[1]) &&
          inner !== nameOf(own) &&
          inner.range[0] !== nameOf(own)?.range[0] &&
          bindingOf(context, inner) === name &&
          (inner.range[0] > start.range[0] || !isFrom(enclosing(inner, FUNCTIONS))) &&
          runsUnder(context, start, inner, depth - 1),
      )
    );
  }

  return from === null;
}

export function namesIn(context: Context, node: Node): ReadonlySet<string> {
  const names = new Set<string>();

  someWithin(node, (inner) => {
    const name = bindingOf(context, inner);

    if (name !== null) names.add(name);

    return false;
  });

  return names;
}

export const isSame = (one: Node, other: Node): boolean =>
  one.type === other.type && one.range[0] === other.range[0] && one.range[1] === other.range[1];

export function receiverOf(call: Call): string | null {
  const { callee } = call;

  return callee.type === "MemberExpression" && callee.object.type === "Identifier"
    ? callee.object.name
    : null;
}

export function isKill(call: Call): boolean {
  const asked = call.arguments.at(-1);

  return (
    calledMethod(call) === "kill" &&
    !(call.arguments.length === 2 && asked?.type === "Literal" && asked.value === 0)
  );
}

function isPlainPause(node: Node): boolean {
  if (node.type !== "NewExpression" || node.callee.type !== "Identifier") return false;
  if (node.callee.name !== "Promise") return false;

  const [executor] = node.arguments;

  if (executor === undefined || !("body" in executor) || executor.body === null) return false;

  const body: Node | undefined =
    "type" in executor.body && executor.body.type === "BlockStatement"
      ? executor.body.body.at(-1)
      : executor.body;
  const only = body?.type === "ExpressionStatement" ? body.expression : body;
  const alone =
    "type" in executor.body &&
    (executor.body.type !== "BlockStatement" || executor.body.body.length === 1);

  return (
    alone &&
    only?.type === "CallExpression" &&
    only.callee.type === "Identifier" &&
    only.callee.name === "setTimeout"
  );
}

function importedModule(context: Context, name: Node): string {
  if (name.type !== "Identifier") return "";

  const from = definitionOf(context, name)?.parent;

  if (from?.type !== "ImportDeclaration" || !from.source.value.startsWith(".")) return "";

  const module = resolve(dirname(context.filename), from.source.value);

  return existsSync(module) ? readFileSync(module, "utf8") : "";
}

export function importedText(context: Context, name: Node): string {
  if (name.type !== "Identifier") return "";

  const definition = definitionOf(context, name);
  const imported =
    definition?.node.type === "ImportSpecifier" && definition.node.imported.type === "Identifier"
      ? definition.node.imported.name
      : name.name;
  const [, made = ""] = importedModule(context, name).split(
    new RegExp(String.raw`\b(?:function ${imported}\b|const ${imported}\b[^=\n]*=)`, "u"),
  );

  return made.split(/\n\}|\n\S[^\n]*;\n|\n\n(?=\S)/u, 1).join("");
}

function isImportedPause(context: Context, call: Call): boolean {
  const text = importedText(context, call.callee);
  const [, alias] = PAUSE_ALIAS.exec(importedModule(context, call.callee)) ?? [];
  const delays = alias !== undefined && new RegExp(String.raw`\b${alias}\(`, "u").test(text);

  return (delays || STARTS_TIMER.test(text)) && !REJECTS.test(text);
}

export function isPause(context: Context, node: Node): boolean {
  if (isPlainPause(node)) return true;
  if (node.type !== "CallExpression") return false;
  if (importedCall(context, node, PAUSES) === "setTimeout") return true;

  if (isImportedPause(context, node)) return true;

  const body = bodyOf(context, node.callee);

  return (
    body !== null &&
    "body" in body &&
    body.body !== null &&
    "type" in body.body &&
    (body.body.type !== "BlockStatement" || body.body.body.length === 1) &&
    someWithin(
      body.body,
      (inner) =>
        isPlainPause(inner) ||
        (inner.type === "CallExpression" && importedCall(context, inner, PAUSES) === "setTimeout"),
    )
  );
}
