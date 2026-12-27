import type { Context, ESTree } from "@oxlint/plugins";

import { definitionOf } from "./bindings.ts";
import { calledMethod, FUNCTIONS, propertyOf, someWithin } from "./tree.ts";

type Node = ESTree.Node;
type Name = Extract<Node, { type: "Identifier" }>;

const MAX_CALL_DEPTH = 3;

export function isGlobalCall(context: Context, call: ESTree.CallExpression, name: string): boolean {
  return (
    call.callee.type === "Identifier" &&
    call.callee.name === name &&
    definitionOf(context, call.callee) === null
  );
}

export function importedCall(
  context: Context,
  call: ESTree.CallExpression,
  modules: ReadonlySet<string>,
): string | null {
  if (call.callee.type !== "Identifier") return null;

  const definition = definitionOf(context, call.callee);

  if (definition?.parent?.type !== "ImportDeclaration") return null;

  const { node, parent } = definition;

  return modules.has(parent.source.value) &&
    node.type === "ImportSpecifier" &&
    node.imported.type === "Identifier"
    ? node.imported.name
    : null;
}

export function initOf(context: Context, name: Name): Node | null {
  const definition = definitionOf(context, name);

  return definition?.node.type === "VariableDeclarator" ? definition.node.init : null;
}

export function holdsKey(
  context: Context,
  value: Node | undefined,
  keys: ReadonlySet<string>,
): boolean {
  if (value === undefined) return false;

  if (value.type === "Identifier") {
    const init = initOf(context, value);

    return init?.type === "ObjectExpression" && holdsKey(context, init, keys);
  }

  return (
    value.type === "ObjectExpression" &&
    value.properties.some((property) =>
      property.type === "SpreadElement"
        ? holdsKey(context, property.argument, keys)
        : property.key.type === "Identifier" && keys.has(property.key.name),
    )
  );
}

function bodyOf(context: Context, callee: Name): Node | null {
  const held = definitionOf(context, callee)?.node;

  if (held === undefined) return null;
  if (FUNCTIONS.has(held.type)) return held;

  const init = held.type === "VariableDeclarator" ? held.init : null;

  return init !== null && FUNCTIONS.has(init.type) ? init : null;
}

export function reaches(
  context: Context,
  start: Node,
  matches: (call: ESTree.CallExpression) => boolean,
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

export const isKill = (call: ESTree.CallExpression): boolean => calledMethod(call) === "kill";

export function isPause(context: Context, call: ESTree.CallExpression): boolean {
  if (importedCall(context, call, new Set(["node:timers/promises"])) === "setTimeout") return true;
  if (call.callee.type !== "Identifier") return false;

  const body = bodyOf(context, call.callee);

  return (
    body !== null &&
    someWithin(
      body,
      (inner) =>
        inner.type === "CallExpression" &&
        inner.callee.type === "Identifier" &&
        inner.callee.name === "setTimeout",
    ) &&
    !someWithin(body, (inner) => propertyOf(inner) === "race")
  );
}
