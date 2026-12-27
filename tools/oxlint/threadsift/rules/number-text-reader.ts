import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree } from "@oxlint/plugins";

import { repositoryPath } from "../shared/bindings.ts";
import { methodOf, nameOfKey, sourceOf } from "../shared/const-source.ts";

const DIGITS_ONLY = /^\^?(?:\[[0-9-]+\]|\\d|[0-9]|\{[0-9,]+\}|[*+?|()]|\(\?:)+\$?$/u;

const READERS = new Set(["Number", "parseInt", "parseFloat"]);

const READS_REQUESTS = /^src\/core\/contract\/|\/http\//u;

const COERCED = new Set(["number", "int", "bigint"]);

function patternOf(context: Context, node: ESTree.Node | undefined): string {
  if (node === undefined) return "";

  const source = sourceOf(context, node);

  if (source.type === "Literal") {
    if ("regex" in source) return source.regex.pattern;

    return typeof source.value === "string" ? source.value : "";
  }

  if (source.type === "TaggedTemplateExpression") {
    return source.quasi.quasis.map(({ value }) => value.raw).join("?");
  }

  return (source.type === "NewExpression" || source.type === "CallExpression") &&
    source.callee.type === "Identifier" &&
    source.callee.name === "RegExp"
    ? patternOf(context, source.arguments[0])
    : "";
}

function hasDigitsPattern(context: Context, schema: ESTree.Node): boolean {
  const call = sourceOf(context, schema);

  if (call.type !== "CallExpression" || call.callee.type !== "MemberExpression") return false;

  return (
    (methodOf(call) === "regex" && DIGITS_ONLY.test(patternOf(context, call.arguments[0]))) ||
    hasDigitsPattern(context, call.callee.object)
  );
}

function readsNumber(context: Context, change: ESTree.Node | undefined): boolean {
  if (change === undefined) return false;

  const reader = sourceOf(context, change);

  if (reader.type === "Identifier") return READERS.has(reader.name);
  if (reader.type === "MemberExpression") return READERS.has(nameOfKey(reader.property) ?? "");
  if (reader.type === "UnaryExpression") return reader.operator === "+";
  if (reader.type === "CallExpression") return readsNumber(context, reader.callee);
  if (reader.type !== "ArrowFunctionExpression") return false;

  if (reader.body.type !== "BlockStatement") return readsNumber(context, reader.body);

  return reader.body.body.some(
    (statement) =>
      statement.type === "ReturnStatement" && readsNumber(context, statement.argument ?? undefined),
  );
}

export const numberTextReaderRule = defineRule({
  meta: {
    type: "problem",
    docs: { description: "Refuse a Zod schema that reads a number from text by its own rule." },
    messages: {
      own: "Read a number from text with CanonicalNumberTextSchema (src/core/contract/canonical-number.ts). A rule of its own accepts other numbers than the rest of the app, so an address that one part makes is refused by another.",
    },
  },
  createOnce(context) {
    return {
      CallExpression(node) {
        if (
          node.callee.type === "MemberExpression" &&
          methodOf(node) === "transform" &&
          readsNumber(context, node.arguments[0]) &&
          hasDigitsPattern(context, node.callee.object)
        ) {
          context.report({ node, messageId: "own" });
        }
      },
      MemberExpression(node) {
        if (
          READS_REQUESTS.test(repositoryPath(context.filename)) &&
          COERCED.has(nameOfKey(node.property) ?? "") &&
          node.object.type === "MemberExpression" &&
          nameOfKey(node.object.property) === "coerce"
        ) {
          context.report({ node, messageId: "own" });
        }
      },
    };
  },
});
