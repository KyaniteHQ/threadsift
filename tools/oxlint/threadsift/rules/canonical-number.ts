import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree } from "@oxlint/plugins";

import { definitionOf } from "../shared/bindings.ts";
import { bare, constantOf, isReference, memberName, usesOf, valueOf } from "../shared/values.ts";

const READERS = new Set(["get", "getItem", "header", "param", "query"]);
const NUMBER_READERS = new Set(["Number", "parseFloat", "parseInt"]);
const PATTERN_CHECKS = new Set(["exec", "match", "test"]);

function propertyOf(node: ESTree.Node): string | null {
  return node.type === "MemberExpression" ? memberName(node) : null;
}

function isPatternCheck(use: ESTree.Node): boolean {
  const { parent } = use;

  if (parent?.type === "CallExpression") return PATTERN_CHECKS.has(propertyOf(parent.callee) ?? "");

  return parent?.type === "MemberExpression" && PATTERN_CHECKS.has(propertyOf(parent) ?? "");
}

function isCheckedFirst(context: Context, node: ESTree.Node): boolean {
  const at = bare(node);
  const constant = isReference(at) ? constantOf(context, at) : null;

  return (
    constant?.id.type === "Identifier" &&
    usesOf(context, constant.id).some((use) => use.range[0] < at.range[0] && isPatternCheck(use))
  );
}

function isLocalMap(context: Context, callee: ESTree.Node): boolean {
  const holder = callee.type === "MemberExpression" ? valueOf(context, callee.object) : null;

  return (
    holder?.type === "NewExpression" && isReference(holder.callee) && holder.callee.name === "Map"
  );
}

function isTextRead(context: Context, node: ESTree.Node | undefined): boolean {
  if (node === undefined || isCheckedFirst(context, node)) return false;

  const at = valueOf(context, node);

  if (at.type === "LogicalExpression") return isTextRead(context, at.left);

  return (
    at.type === "CallExpression" &&
    READERS.has(propertyOf(at.callee) ?? "") &&
    !isLocalMap(context, at.callee)
  );
}

function readsNumber(callee: ESTree.Node): boolean {
  if (isReference(callee)) return NUMBER_READERS.has(callee.name);

  return (
    callee.type === "MemberExpression" &&
    isReference(callee.object) &&
    callee.object.name === "Number" &&
    NUMBER_READERS.has(propertyOf(callee) ?? "")
  );
}

function isZod(context: Context, node: ESTree.Node): boolean {
  if (!isReference(node)) return false;

  const declared = definitionOf(context, node)?.parent;

  return (
    node.name === "z" ||
    (declared?.type === "ImportDeclaration" && /^zod(?:\/|$)/u.test(declared.source.value))
  );
}

function isUncheckedTransform({ callee, arguments: [change] }: ESTree.CallExpression): boolean {
  if (callee.type !== "MemberExpression" || propertyOf(callee) !== "transform") return false;
  if (change === undefined || !readsNumber(change)) return false;

  let at: ESTree.Node = callee.object;

  while (at.type === "CallExpression" && at.callee.type === "MemberExpression") {
    if (propertyOf(at.callee) === "regex") return false;
    if (propertyOf(at.callee) === "string") return true;

    at = at.callee.object;
  }

  return false;
}

export const canonicalNumberRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Refuse z.coerce and Number() on text from a request, an address or storage: both read 0x10, 1e3, +16, spaces and the empty text as numbers.",
    },
    messages: {
      coerce:
        "z.coerce reads 0x10, 1e3, +16, spaces and the empty text as numbers, so one record gets several addresses. Parse an id or a cursor with CanonicalNumberTextSchema (src/core/contract/canonical-number.ts). A digit pattern alone is not enough for an id, because 016 passes it. For digits that name no record, check the text with a pattern first, then transform it. z.coerce.boolean reads the text false as true, so name the texts it takes with z.enum.",
      bare: "Number(), parseInt() and a unary plus read null, the empty text, 0x10, 1e3 and spaces as numbers. Parse this text with CanonicalNumberTextSchema (src/core/contract/canonical-number.ts). For digits that name no record, a pattern check before the conversion is enough.",
    },
  },
  createOnce(context) {
    return {
      MemberExpression(node) {
        if (propertyOf(node) === "coerce" && isZod(context, node.object)) {
          context.report({ node, messageId: "coerce" });
        }
      },
      UnaryExpression(node) {
        if (node.operator === "+" && isTextRead(context, node.argument)) {
          context.report({ node, messageId: "bare" });
        }
      },
      CallExpression(node) {
        if (
          isUncheckedTransform(node) ||
          (readsNumber(node.callee) && isTextRead(context, node.arguments[0]))
        ) {
          context.report({ node, messageId: "bare" });
        }
      },
    };
  },
});
