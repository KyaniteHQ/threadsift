import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree } from "@oxlint/plugins";

import { resolved } from "../shared/bindings.ts";
import {
  calledMethod,
  calledName,
  enclosing,
  FUNCTIONS,
  keyOf,
  propertyOf,
  someWithin,
} from "../shared/tree.ts";

type Node = ESTree.Node;

const CIPHERS: ReadonlySet<string | null> = new Set(["createCipheriv", "createDecipheriv"]);

const AUTHENTICATED = /gcm|ccm|ocb|poly1305/iu;

function isEmpty(value: Node): boolean {
  return (
    (value.type === "Identifier" && value.name === "undefined") ||
    (value.type === "NewExpression" && value.arguments.length === 0)
  );
}

function isBound(context: Context, algorithm: Node): boolean {
  const given = resolved(context, algorithm);

  return (
    given.type === "ObjectExpression" &&
    given.properties.some(
      (property) =>
        property.type === "Property" &&
        keyOf(property) === "additionalData" &&
        !isEmpty(resolved(context, property.value)),
    )
  );
}

function isSubtle(node: Node): boolean {
  return node.type === "Identifier" ? node.name === "subtle" : propertyOf(node) === "subtle";
}

function isUnboundCipher(context: Context, call: ESTree.CallExpression): boolean {
  const [name] = call.arguments;

  if (!CIPHERS.has(calledName(call)) || name === undefined) return false;

  const algorithm = resolved(context, name);
  const scope = enclosing(call, FUNCTIONS);

  return (
    (algorithm.type !== "Literal" || AUTHENTICATED.test(String(algorithm.value))) &&
    (scope === null || !someWithin(scope, (inner) => calledMethod(inner) === "setAAD"))
  );
}

export const boundEncryptionRule = defineRule({
  meta: {
    type: "problem",
    docs: { description: "Require additional data on every authenticated encryption." },
    messages: {
      unbound:
        "Without additional data a sealed value opens in every place that holds one, so whoever can write a row can move a secret to another purpose. Bind it to its purpose, as seal does (src/core/kernel/sealed-secret.ts).",
    },
  },
  createOnce(context) {
    return {
      CallExpression(call) {
        const [algorithm] = call.arguments;
        const { callee } = call;

        const isUnbound =
          calledMethod(call) === "encrypt" &&
          callee.type === "MemberExpression" &&
          (isSubtle(callee.object) || isSubtle(resolved(context, callee.object))) &&
          algorithm !== undefined &&
          !isBound(context, algorithm);

        if (isUnbound || isUnboundCipher(context, call)) {
          context.report({ node: call, messageId: "unbound" });
        }
      },
    };
  },
});
