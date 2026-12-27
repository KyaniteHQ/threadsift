import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree } from "@oxlint/plugins";

import { definitionOf } from "../shared/bindings.ts";

const HELPERS = new Set(["filled"]);
const PLURAL_SLOT = /(?<!\bof )\{(\w+)\} (?:[a-z]+ )?[a-z]{2,}s\b/gu;
const CONSTANT = /^[A-Z][A-Z\d_]*$/u;
const GLOBALS = new Set(["String", "Math", "groupedNumber", "undefined"]);

function propertyOf(object: ESTree.ObjectExpression, wanted: string): ESTree.Expression | null {
  for (const property of object.properties) {
    if (property.type !== "Property" || property.computed) continue;

    const { key, value } = property;
    const name = key.type === "Identifier" ? key.name : key.type === "Literal" ? key.value : null;

    if (name === wanted) return value;
  }

  return null;
}

function bare(expression: ESTree.Expression): ESTree.Expression {
  return expression.type === "TSAsExpression" || expression.type === "TSSatisfiesExpression"
    ? bare(expression.expression)
    : expression;
}

function resolved(context: Context, expression: ESTree.Expression): ESTree.Expression | null {
  if (expression.type === "Literal" || expression.type === "TemplateLiteral") return expression;

  if (expression.type === "Identifier") {
    const definition = definitionOf(context, expression);

    return definition?.type === "Variable" &&
      definition.node.type === "VariableDeclarator" &&
      definition.node.init !== null
      ? bare(definition.node.init)
      : null;
  }

  if (expression.type !== "MemberExpression") return null;

  const holder = resolved(context, expression.object);
  const { property } = expression;
  const name =
    !expression.computed && property.type === "Identifier"
      ? property.name
      : property.type === "Literal" && typeof property.value === "string"
        ? property.value
        : null;

  if (holder?.type !== "ObjectExpression" || name === null) return null;

  const value = propertyOf(holder, name);

  return value === null ? null : bare(value);
}

function textOf(context: Context, expression: ESTree.Expression): string | null {
  const text = resolved(context, expression);

  if (text?.type === "Literal") return typeof text.value === "string" ? text.value : null;

  return text?.type === "TemplateLiteral"
    ? text.quasis.map(({ value }) => value.cooked ?? "").join("#")
    : null;
}

function mayBeOne(context: Context, value: ESTree.Expression): boolean {
  const names = context.sourceCode.getText(value).match(/(?<![.\w])[A-Za-z_$][\w$]*/gu) ?? [];

  return names.some((name) => !CONSTANT.test(name) && !GLOBALS.has(name));
}

function returnsAtOne(context: Context, statement: ESTree.Node): boolean {
  return (
    statement.type === "IfStatement" &&
    /=== 1\b/u.test(context.sourceCode.getText(statement.test)) &&
    /\breturn\b/u.test(context.sourceCode.getText(statement.consequent))
  );
}

function isGuarded(context: Context, call: ESTree.Node): boolean {
  let child: ESTree.Node = call;
  let at = call.parent;

  while (at !== null) {
    if (
      (at.type === "ConditionalExpression" || at.type === "IfStatement") &&
      at.test !== child &&
      /[<>]|=== 1\b/u.test(context.sourceCode.getText(at.test))
    ) {
      return true;
    }

    if (
      at.type === "BlockStatement" &&
      at.body.some((statement) => statement.end <= call.start && returnsAtOne(context, statement))
    ) {
      return true;
    }

    child = at;
    at = at.parent;
  }

  return false;
}

export const countedTextRule = defineRule({
  meta: {
    type: "problem",
    docs: { description: "A text with a counted noun has a singular form too." },
    messages: {
      plural:
        'At 1 this text reads "1 {{noun}}". Give it a singular and a plural template and fill them through plural(count, one, many, values) of web/src/base/plural.ts.',
    },
  },
  createOnce(context) {
    return {
      CallExpression(node) {
        const { callee, arguments: args } = node;
        const [template, values] = args;

        if (
          callee.type !== "Identifier" ||
          !HELPERS.has(callee.name) ||
          template === undefined ||
          template.type === "SpreadElement" ||
          values?.type !== "ObjectExpression"
        ) {
          return;
        }

        const text = textOf(context, template);

        if (text === null || isGuarded(context, node)) return;

        for (const [found, slot = ""] of text.matchAll(PLURAL_SLOT)) {
          const value = propertyOf(values, slot);

          if (value !== null && mayBeOne(context, value)) {
            context.report({
              node,
              messageId: "plural",
              data: { noun: found.slice(found.indexOf("}") + 2) },
            });
          }
        }
      },
    };
  },
});
