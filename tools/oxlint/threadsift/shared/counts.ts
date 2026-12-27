import type { Context, ESTree } from "@oxlint/plugins";

import { bare, memberName, valueOf } from "./values.ts";

const CONSTANT = /^[A-Z][A-Z\d_]*$/u;
const GLOBALS = new Set(["Math", "Number", "String", "groupedNumber", "null", "undefined"]);
const COUNT_NAME =
  /^(?:n|left|found|done|shown|size|length)$|(?:count|total|amount|number)s?$|^(?:count|num|total)[A-Z]/iu;
const PLURAL = /^ (?:(?!of |and |or )[a-z-]+ )?([a-z]{2,}(?<![isu])s)\b/u;
const NOT_NOUNS = new Set(["always", "does", "has", "needs", "plus", "was", "yes"]);

export function mayBeOne(context: Context, value: ESTree.Node): boolean {
  const names = context.sourceCode.getText(value).match(/(?<![.\w"'])[A-Za-z_$][\w$]*/gu) ?? [];

  return names.some((name) => !CONSTANT.test(name) && !GLOBALS.has(name));
}

export function pluralAfter(text: string): string | null {
  const [found, noun = ""] = PLURAL.exec(text) ?? [];

  return found === undefined || NOT_NOUNS.has(noun) ? null : found.trim();
}

export function countIn(context: Context, node: ESTree.Node): ESTree.Node | null {
  const at = bare(node);

  if (at.type === "CallExpression") {
    const [held] = at.arguments;
    const shown =
      at.callee.type === "Identifier" && /^(?:String|groupedNumber)$/u.test(at.callee.name);

    return shown && held !== undefined && mayBeOne(context, held) ? held : null;
  }

  if (at.type === "MemberExpression") {
    return COUNT_NAME.test(memberName(at) ?? "") ? at : null;
  }

  if (at.type !== "Identifier" || CONSTANT.test(at.name)) return null;

  const isNumber = new RegExp(String.raw`\b${at.name}\??: number\b`, "u").test(
    context.sourceCode.text,
  );
  const value = valueOf(context, at);

  return isNumber || COUNT_NAME.test(at.name) || (value !== at && countIn(context, value) !== null)
    ? at
    : null;
}

function atOne(left: number, operator: string, right: number): boolean | null {
  switch (operator) {
    case "===":
    case "==":
      return left === right;
    case "!==":
    case "!=":
      return left !== right;
    case "<":
      return left < right;
    case "<=":
      return left <= right;
    case ">":
      return left > right;
    case ">=":
      return left >= right;
    default:
      return null;
  }
}

function holdsAtOne(context: Context, test: ESTree.Node, count: string): boolean | null {
  const at = valueOf(context, test);

  if (at.type === "UnaryExpression" && at.operator === "!") {
    const inner = holdsAtOne(context, at.argument, count);

    return inner === null ? null : !inner;
  }

  if (at.type === "LogicalExpression") {
    const left = holdsAtOne(context, at.left, count);
    const right = holdsAtOne(context, at.right, count);

    if (left === null || right === null) return left ?? right;

    return at.operator === "||" ? left || right : left && right;
  }

  if (at.type !== "BinaryExpression") return null;

  const isCount = (node: ESTree.Node) => {
    const text = context.sourceCode.getText(node);

    return new RegExp(
      String.raw`(?<![\w.])${text.replaceAll(/[$()*+.?[\\\]^{|}]/gu, String.raw`\$&`)}(?![\w])`,
      "u",
    ).test(count);
  };

  if (at.right.type === "Literal" && typeof at.right.value === "number" && isCount(at.left)) {
    return atOne(1, at.operator, at.right.value);
  }

  return at.left.type === "Literal" && typeof at.left.value === "number" && isCount(at.right)
    ? atOne(at.left.value, at.operator, 1)
    : null;
}

function leaves(statement: ESTree.Node): boolean {
  if (statement.type === "BlockStatement") return statement.body.some((each) => leaves(each));

  return statement.type === "ReturnStatement" || statement.type === "ThrowStatement";
}

export function excludesOne(context: Context, node: ESTree.Node, counted: ESTree.Node): boolean {
  const count = `${context.sourceCode.getText(counted)} ${context.sourceCode.getText(valueOf(context, counted))}`;
  let child = node;
  let at = node.parent;

  while (at !== null) {
    if ((at.type === "ConditionalExpression" || at.type === "IfStatement") && at.test !== child) {
      if (holdsAtOne(context, at.test, count) === (at.alternate === child)) return true;
    } else if (at.type === "LogicalExpression" && at.right === child) {
      if (holdsAtOne(context, at.left, count) === (at.operator === "||")) return true;
    } else if (at.type === "BlockStatement") {
      const left = at.body.some(
        (statement) =>
          statement.type === "IfStatement" &&
          statement.range[1] <= node.range[0] &&
          leaves(statement.consequent) &&
          holdsAtOne(context, statement.test, count) === true,
      );

      if (left) return true;
    } else if (
      at.type === "CallExpression" &&
      /^plural/iu.test(context.sourceCode.getText(at.callee))
    ) {
      return true;
    }

    child = at;
    at = at.parent;
  }

  return false;
}
