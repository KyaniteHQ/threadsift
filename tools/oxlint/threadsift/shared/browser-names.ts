import type { Context, ESTree } from "@oxlint/plugins";

import { definitionOf } from "./bindings.ts";
import { memberName, unwrapped } from "./node-walk.ts";
import type { Node } from "./node-walk.ts";

const GLOBAL_OBJECTS = new Set(["globalThis", "self", "window"]);

const MAX_ALIAS_DEPTH = 4;

function takenFrom(pattern: ESTree.ObjectPattern, local: string): string | null {
  for (const property of pattern.properties) {
    if (
      property.type === "Property" &&
      property.key.type === "Identifier" &&
      property.value.type === "Identifier" &&
      property.value.name === local
    ) {
      return property.key.name;
    }
  }

  return null;
}

export function browserName(context: Context, node: Node, depth = 0): string | null {
  if (depth > MAX_ALIAS_DEPTH) return null;

  const isGlobalObject = (object: Node): boolean =>
    GLOBAL_OBJECTS.has(browserName(context, object, depth + 1) ?? "");

  if (node.type === "MemberExpression") {
    return isGlobalObject(node.object) ? memberName(node) : null;
  }

  if (node.type !== "Identifier") return null;

  const definition = definitionOf(context, node);

  if (definition === null) return node.name;

  const { node: source, type } = definition;

  if (type === "Parameter" || source.type !== "VariableDeclarator" || source.init === null) {
    return null;
  }

  if (source.id.type === "Identifier") return browserName(context, source.init, depth + 1);

  return source.id.type === "ObjectPattern" && isGlobalObject(source.init)
    ? takenFrom(source.id, node.name)
    : null;
}

export function valueOf(context: Context, given: Node, depth = 0): Node {
  const node = unwrapped(given);

  if (node.type !== "Identifier" || depth > MAX_ALIAS_DEPTH) return node;

  const definition = definitionOf(context, node);
  const source = definition?.node;

  return definition?.parent?.type === "VariableDeclaration" &&
    definition.parent.kind === "const" &&
    source?.type === "VariableDeclarator" &&
    source.id.type === "Identifier" &&
    source.init !== null
    ? valueOf(context, source.init, depth + 1)
    : node;
}
