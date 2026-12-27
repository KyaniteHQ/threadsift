import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree } from "@oxlint/plugins";

import { repositoryPath } from "../shared/bindings.ts";
import { methodOf, nameOfKey, sourceOf } from "../shared/const-source.ts";

const DIGITS_ONLY = /^\^?(?:\[[0-9-]+\]|\\d|[0-9]|\{[0-9,]+\}|[*+?|()]|\(\?:)+\$?$/u;

const ID_PATTERN = /^\^\[1-9\](?:\\d|\[0-9\])(?:[*+]|\{\d,1[4-9]\})\$$/u;
const PARSERS = new Set(["parseInt", "parseFloat"]);
const JUDGES = new Set(["isInteger", "isSafeInteger", "isNaN", "isFinite"]);
const BINARY_RADIX = new Set<unknown>([2, 8, 16]);
const READS_CONFIG = /^src\/targets\/|^src\/core\/contract\/canonical-number\.ts$/u;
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

function isTextOnly({ parent }: ESTree.Node): boolean {
  return parent?.type === "CallExpression" && methodOf(parent) === "regex";
}

function isOwnReader(context: Context, node: ESTree.CallExpression): boolean {
  const { callee } = node;
  const [text, radix] = node.arguments;
  const isPlain = callee.type === "Identifier";
  const isOfNumber =
    callee.type === "MemberExpression" &&
    callee.object.type === "Identifier" &&
    callee.object.name === "Number";
  const name = isPlain ? callee.name : isOfNumber ? (methodOf(node) ?? "") : "";

  if (PARSERS.has(name)) {
    return !(radix?.type === "Literal" && BINARY_RADIX.has(radix.value));
  }

  const made = JUDGES.has(name) && text !== undefined ? sourceOf(context, text) : null;

  return (
    made?.type === "CallExpression" &&
    made.callee.type === "Identifier" &&
    made.callee.name === "Number"
  );
}

export const numberTextReaderRule = defineRule({
  meta: {
    type: "problem",
    docs: { description: "Refuse a number read from text by its own rule." },
    messages: {
      own: "Read a number from text with CanonicalNumberTextSchema (src/core/contract/canonical-number.ts). A rule of its own accepts other numbers than the rest of the app, so an address that one part makes is refused by another.",
    },
  },
  createOnce(context) {
    const readsConfig = (): boolean => READS_CONFIG.test(repositoryPath(context.filename));

    return {
      Literal(node) {
        if (
          "regex" in node &&
          ID_PATTERN.test(node.regex.pattern) &&
          !isTextOnly(node) &&
          !readsConfig()
        ) {
          context.report({ node, messageId: "own" });
        }
      },
      CallExpression(node) {
        if (isOwnReader(context, node) && !readsConfig()) {
          context.report({ node, messageId: "own" });
        }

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
