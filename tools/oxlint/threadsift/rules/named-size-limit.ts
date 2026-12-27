import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree } from "@oxlint/plugins";

import { methodOf, nameOfKey, sourceOf, withoutTypes } from "../shared/const-source.ts";

const BOUNDS = new Set(["max", "length", "min", "maxLength", "minLength"]);

const SIZE_CHECKS = new Set(["maxLength", "minLength", "length"]);

const NUMERIC = /number|int|float|date|nan/iu;

const COMPARED = new Set(["<", ">", "<=", ">="]);

const COUNTED = /^(?:length|size|byteLength)$|(?:Count|Length)$/u;

const TELLING = 8;

function schemaMakerOf(context: Context, expression: ESTree.Node): string | null {
  const maker = sourceOf(context, expression);

  if (maker.type === "CallExpression") return schemaMakerOf(context, maker.callee);
  if (maker.type !== "MemberExpression") return null;

  return maker.object.type === "Identifier" && maker.object.name === "z"
    ? nameOfKey(maker.property)
    : (coercedOf(maker) ?? schemaMakerOf(context, maker.object));
}

function coercedOf(maker: ESTree.MemberExpression): string | null {
  return maker.object.type === "MemberExpression" &&
    nameOfKey(maker.object.property) === "coerce" &&
    maker.object.object.type === "Identifier" &&
    maker.object.object.name === "z"
    ? nameOfKey(maker.property)
    : null;
}

function bareNumber(node: ESTree.Node | undefined): number | null {
  if (node === undefined) return null;

  const value = withoutTypes(node);

  if (value.type === "BinaryExpression") {
    const left = bareNumber(value.left);
    const right = bareNumber(value.right);

    return left === null || right === null ? null : Math.max(left, right);
  }

  return value.type === "Literal" && typeof value.value === "number" ? value.value : null;
}

function counts(node: ESTree.Node): boolean {
  const counted = withoutTypes(node);

  if (counted.type === "MemberExpression") {
    return COUNTED.test(nameOfKey(counted.property) ?? "");
  }

  return (
    counted.type === "CallExpression" &&
    counted.callee.type === "Identifier" &&
    COUNTED.test(counted.callee.name)
  );
}

export const namedSizeLimitRule = defineRule({
  meta: {
    type: "problem",
    docs: { description: "Refuse a bare number as the size limit of a text or a list." },
    messages: {
      bare: "Give this size limit a name, and derive it from the limit it depends on. A number written here drifts from the longest value that the rest of the app makes or takes. Use the constant of the contract module that owns the value, or declare it there.",
    },
  },
  createOnce(context) {
    const boundsSize = (node: ESTree.CallExpression): boolean => {
      const method = methodOf(node);

      if (method === null || !BOUNDS.has(method) || node.callee.type !== "MemberExpression") {
        return false;
      }

      if (node.callee.object.type === "Identifier" && node.callee.object.name === "z") {
        return SIZE_CHECKS.has(method);
      }

      const maker = schemaMakerOf(context, node.callee.object);

      return maker !== null && !NUMERIC.test(maker);
    };

    return {
      CallExpression(node) {
        const [bound] = node.arguments;

        if (bound !== undefined && (bareNumber(bound) ?? 0) > 1 && boundsSize(node)) {
          context.report({ node: bound, messageId: "bare" });
        }
      },
      BinaryExpression(node) {
        if (!COMPARED.has(node.operator)) return;

        for (const [bound, counted] of [
          [node.right, node.left],
          [node.left, node.right],
        ] as const) {
          if ((bareNumber(bound) ?? 0) >= TELLING && counts(counted)) {
            context.report({ node: bound, messageId: "bare" });
          }
        }
      },
    };
  },
});
