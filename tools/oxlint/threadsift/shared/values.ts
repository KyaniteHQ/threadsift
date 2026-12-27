import type { Context, ESTree } from "@oxlint/plugins";

import { definitionOf } from "./bindings.ts";
import { isFunction } from "./jsx.ts";
import type { FunctionNode } from "./jsx.ts";

const MAX_DEPTH = 6;

export function bare(node: ESTree.Node): ESTree.Node {
  return node.type === "ChainExpression" ||
    node.type === "ParenthesizedExpression" ||
    node.type === "TSAsExpression" ||
    node.type === "TSNonNullExpression" ||
    node.type === "TSSatisfiesExpression"
    ? bare(node.expression)
    : node;
}

export function constantOf(
  context: Context,
  identifier: ESTree.IdentifierReference,
): ESTree.VariableDeclarator | null {
  const definition = definitionOf(context, identifier);

  return definition?.type === "Variable" &&
    definition.node.type === "VariableDeclarator" &&
    definition.parent?.type === "VariableDeclaration" &&
    definition.parent.kind === "const"
    ? definition.node
    : null;
}

export function isReference(node: ESTree.Node): node is ESTree.IdentifierReference {
  return node.type === "Identifier";
}

export function valueOf(context: Context, node: ESTree.Node, depth = 0): ESTree.Node {
  const at = bare(node);

  if (!isReference(at) || depth > MAX_DEPTH) return at;

  const constant = constantOf(context, at);

  return constant === null || constant.id.type !== "Identifier" || constant.init === null
    ? at
    : valueOf(context, constant.init, depth + 1);
}

function nameIn(key: ESTree.PropertyKey, computed: boolean): string | null {
  if (key.type === "Literal") return String(key.value);

  return key.type === "Identifier" && !computed ? key.name : null;
}

export function entriesOf(object: ESTree.ObjectExpression): Map<string, ESTree.Node> {
  return new Map(
    object.properties.flatMap((property): Array<[string, ESTree.Node]> => {
      const name = property.type === "Property" ? nameIn(property.key, property.computed) : null;

      return property.type === "Property" && name !== null ? [[name, property.value]] : [];
    }),
  );
}

export function memberName({ property, computed }: ESTree.MemberExpression): string | null {
  return property.type === "PrivateIdentifier" ? null : nameIn(property, computed);
}

interface Read {
  readonly name: string;
  readonly from: ESTree.Node;
}

export function takenFrom(pattern: ESTree.Node, name: string): string | null {
  if (pattern.type !== "ObjectPattern") return null;

  for (const property of pattern.properties) {
    if (
      property.type === "Property" &&
      property.value.type === "Identifier" &&
      property.value.name === name
    ) {
      return nameIn(property.key, property.computed);
    }
  }

  return null;
}

export function readOf(context: Context, node: ESTree.Node): Read | null {
  const at = valueOf(context, node);

  if (at.type === "MemberExpression") {
    const name = memberName(at);

    return name === null ? null : { name, from: bare(at.object) };
  }

  const definition = isReference(at) ? definitionOf(context, at) : null;

  if (!isReference(at) || definition === null) return null;

  if (definition.node.type === "VariableDeclarator") {
    const { id, init } = definition.node;
    const name = takenFrom(id, at.name);

    return name === null || init === null ? null : { name, from: bare(init) };
  }

  if (!isFunction(definition.node)) return null;

  for (const parameter of definition.node.params) {
    const name = takenFrom(parameter, at.name);

    if (name !== null) return { name, from: parameter };
  }

  return null;
}

export function functionNamed(context: Context, node: ESTree.Node): FunctionNode | null {
  const at = valueOf(context, node);

  if (isFunction(at)) return at;

  const definition = isReference(at) ? definitionOf(context, at) : null;

  return definition?.type === "FunctionName" && isFunction(definition.node)
    ? definition.node
    : null;
}

export function withoutCase(node: ESTree.Node): ESTree.Node {
  const at = bare(node);

  return at.type === "CallExpression" &&
    at.callee.type === "MemberExpression" &&
    /^(?:to(?:Locale)?(?:Lower|Upper)Case|trim)$/u.test(memberName(at.callee) ?? "")
    ? withoutCase(at.callee.object)
    : at;
}

function writtenAs(context: Context, node: ESTree.Node): ESTree.Node | null {
  const at = valueOf(context, node);

  if (at.type !== "MemberExpression") return at;

  const holder = writtenAs(context, at.object);
  const name = memberName(at);

  if (holder?.type !== "ObjectExpression" || name === null) return null;

  const value = entriesOf(holder).get(name);

  return value === undefined ? null : writtenAs(context, value);
}

export function textOf(context: Context, node: ESTree.Node): string | null {
  const at = writtenAs(context, node);

  if (at?.type === "Literal") return typeof at.value === "string" ? at.value : null;

  return at?.type === "TemplateLiteral"
    ? at.quasis.map(({ value }) => value.cooked ?? "").join("#")
    : null;
}

export function usesOf(context: Context, declared: ESTree.BindingIdentifier): Array<ESTree.Node> {
  let scope = context.sourceCode.getScope(declared);

  while (scope.upper !== null && !scope.set.has(declared.name)) scope = scope.upper;

  return (scope.set.get(declared.name)?.references ?? []).flatMap(({ identifier }) =>
    identifier.range[0] === declared.range[0] ? [] : [identifier],
  );
}
