import type { Context, ESTree } from "@oxlint/plugins";

import { definitionOf } from "./bindings.ts";
import type { Name } from "./bindings.ts";

const MAX_ALIAS_DEPTH = 4;

export function withoutTypes(node: ESTree.Node): ESTree.Node {
  return node.type === "TSAsExpression" ||
    node.type === "TSSatisfiesExpression" ||
    node.type === "TSNonNullExpression" ||
    node.type === "ChainExpression" ||
    node.type === "ParenthesizedExpression"
    ? withoutTypes(node.expression)
    : node;
}

export function sourceOf(context: Context, node: ESTree.Node, depth = 0): ESTree.Node {
  const bare = withoutTypes(node);

  if (bare.type !== "Identifier" || depth > MAX_ALIAS_DEPTH) return bare;

  const { node: declared, parent } = definitionOf(context, bare) ?? {};

  return declared?.type === "VariableDeclarator" &&
    declared.id.type === "Identifier" &&
    declared.init !== null &&
    parent?.type === "VariableDeclaration" &&
    parent.kind === "const"
    ? sourceOf(context, declared.init, depth + 1)
    : bare;
}

export function argumentsOf(context: Context, node: ESTree.Node): ReadonlyArray<ESTree.Node> {
  const bare = withoutTypes(node);

  if (bare.type !== "Identifier") return [];

  const { type, node: owner } = definitionOf(context, bare) ?? {};

  if (type !== "Parameter" || owner === undefined || !("params" in owner)) return [];

  const at = owner.params.findIndex((parameter) => {
    const bound = parameter.type === "AssignmentPattern" ? parameter.left : parameter;

    return bound.type === "Identifier" && bound.name === bare.name;
  });
  const [called] =
    owner.type === "FunctionDeclaration"
      ? context.sourceCode.getDeclaredVariables(owner)
      : owner.parent.type === "VariableDeclarator"
        ? context.sourceCode.getDeclaredVariables(owner.parent)
        : [];

  return (called?.references ?? []).flatMap(({ identifier: { parent } }) =>
    parent?.type === "CallExpression" &&
    parent.callee.type === "Identifier" &&
    parent.callee.name === called?.name
      ? (parent.arguments[at] ?? [])
      : [],
  );
}

export function importedName(context: Context, name: Name): string {
  const { node } = definitionOf(context, name) ?? {};

  return node?.type === "ImportSpecifier" && node.imported.type === "Identifier"
    ? node.imported.name
    : name.name;
}

export function nameOfKey(property: ESTree.Node): string | null {
  if (property.type === "Identifier" || property.type === "PrivateIdentifier") return property.name;

  return property.type === "Literal" && typeof property.value === "string" ? property.value : null;
}

export function methodOf(call: ESTree.CallExpression): string | null {
  return call.callee.type === "MemberExpression" ? nameOfKey(call.callee.property) : null;
}

export function sqlText(context: Context, template: ESTree.TemplateLiteral, depth = 0): string {
  return template.quasis
    .map(({ value }, at) => {
      const inserted = template.expressions[at];

      return value.raw + (inserted === undefined ? "" : insertedText(context, inserted, depth));
    })
    .join("");
}

function insertedText(context: Context, inserted: ESTree.Node, depth: number): string {
  const source = sourceOf(context, inserted);

  if (source.type === "Literal" && typeof source.value === "string") return source.value;
  if (depth > MAX_ALIAS_DEPTH) return "?";
  if (source.type === "TaggedTemplateExpression") {
    return `(${sqlText(context, source.quasi, depth + 1)})`;
  }

  if (source.type === "TemplateLiteral") return sqlText(context, source, depth + 1);

  return source.type === "MemberExpression" || source.type === "Identifier"
    ? context.sourceCode.getText(source)
    : "?";
}
