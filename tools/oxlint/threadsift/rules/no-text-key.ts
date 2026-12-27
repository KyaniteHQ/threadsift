import { defineRule } from "@oxlint/plugins";
import type { Context } from "@oxlint/plugins";

import type { Node } from "../shared/react-code.ts";
import {
  attributesOf,
  calleeName,
  functionAround,
  nameOfFunction,
  nodesIn,
  pathOf,
  spreadOut,
  valueOf,
  variableOf,
} from "../shared/react-code.ts";

const UNIQUE =
  /(?:^|\.|[a-z_])(?:code|domain|handle|hash|href|id|index|key|kind|number|path|slug|token|url|uuid)$/iu;
const COUNTED = /^(?:entries|keyed|keys)$|unique|distinct/iu;

function listOf(element: Node): Node | null {
  const run = functionAround(element);
  const mapped = run?.parent;

  if (mapped?.type !== "CallExpression") return null;

  const name = calleeName(mapped);

  if (name === "from") return mapped.arguments[0] ?? null;

  return (name === "map" || name === "flatMap") && mapped.callee.type === "MemberExpression"
    ? mapped.callee.object
    : null;
}

function passedList(context: Context, element: Node): Node | null {
  const run = functionAround(element);
  const name = run === null ? null : nameOfFunction(run);
  const variable =
    run === null || name === null
      ? undefined
      : context.sourceCode.getScope(run).upper?.set.get(name);

  for (const { identifier } of variable?.references ?? []) {
    const call = identifier.parent;

    if (
      call?.type === "CallExpression" &&
      call.callee.type === "MemberExpression" &&
      calleeName(call) === "map"
    ) {
      return call.callee.object;
    }
  }

  return null;
}

function cannotRepeat(context: Context, list: Node): boolean {
  const known = spreadOut(context, list);

  return (
    valueOf(context, list).type === "ArrayExpression" ||
    known.some(
      (node) =>
        (node.type === "NewExpression" &&
          node.callee.type === "Identifier" &&
          /^(?:Map|Set)$/u.test(node.callee.name)) ||
        COUNTED.test(calleeName(node) ?? "") ||
        (node.type === "Identifier" && /^[A-Z][A-Z\d]*(?:_[A-Z\d]+)*$/u.test(node.name)),
    )
  );
}

function showsText(context: Context, shown: Node, text: string): boolean {
  const node = valueOf(context, shown);

  if (pathOf(context, shown) === text) return true;

  if (node.type === "TemplateLiteral") {
    return node.expressions.some((each) => showsText(context, each, text));
  }

  if (node.type === "ConditionalExpression") {
    return showsText(context, node.consequent, text) || showsText(context, node.alternate, text);
  }

  if (node.type === "LogicalExpression") {
    return showsText(context, node.left, text) || showsText(context, node.right, text);
  }

  return (
    node.type === "CallExpression" &&
    node.callee.type === "MemberExpression" &&
    showsText(context, node.callee.object, text)
  );
}

function isGroupName(context: Context, key: Node): boolean {
  const name = variableOf(context, key)?.defs[0]?.name;
  const pattern = name?.parent;

  return pattern?.type === "ArrayPattern" && pattern.elements[0] === name;
}

function textOf(context: Context, key: Node): string | null {
  const value = valueOf(context, key);

  if (value.type !== "TemplateLiteral") return pathOf(context, key);

  const [only, ...more] = value.expressions;

  return only !== undefined && more.length === 0 ? pathOf(context, only) : null;
}

export const noTextKeyRule = defineRule({
  meta: {
    type: "problem",
    docs: { description: "Refuse a displayed text as the React key of its element." },
    messages: {
      repeats:
        "Two equal texts give two elements one key, and React then mixes them up. Key the element by an id, or map keyed(texts) (web/src/base/keyed.ts), which counts the repeats.",
    },
  },
  createOnce(context) {
    return {
      JSXElement(element) {
        const key = attributesOf(context, element.openingElement).given.get("key");
        const list = listOf(element) ?? passedList(context, element);

        if (key?.type !== "JSXExpressionContainer" || list === null) return;

        const text = textOf(context, key.expression);

        if (
          text === null ||
          UNIQUE.test(text) ||
          isGroupName(context, key.expression) ||
          cannotRepeat(context, list)
        ) {
          return;
        }

        const shown = element.children.some((child) =>
          nodesIn(context, child).some(
            (node) =>
              node.type === "JSXExpressionContainer" &&
              node.parent?.type !== "JSXAttribute" &&
              showsText(context, node.expression, text),
          ),
        );

        if (shown) context.report({ node: element.openingElement, messageId: "repeats" });
      },
    };
  },
});
