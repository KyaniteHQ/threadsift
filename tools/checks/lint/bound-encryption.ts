import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree } from "@oxlint/plugins";

import { functionAround, keyName, nameOf, someWithin, valueOf } from "./syntax.ts";

type Node = ESTree.Node;

const CIPHERS: ReadonlySet<string | null> = new Set(["createCipheriv", "createDecipheriv"]);

const AUTHENTICATED = /gcm|ccm|ocb|poly1305/iu;

const calledName = (node: Node): string | null =>
  node.type === "CallExpression" ? nameOf(node.callee) : null;

function isEmpty(value: Node): boolean {
  return (
    (value.type === "Identifier" && value.name === "undefined") ||
    (value.type === "NewExpression" && value.arguments.length === 0)
  );
}

function isBound(context: Context, algorithm: Node): boolean {
  const given = valueOf(context, algorithm);

  return (
    given.type === "ObjectExpression" &&
    given.properties.some(
      (property) =>
        property.type === "Property" &&
        keyName(property.key, property.computed) === "additionalData" &&
        !isEmpty(valueOf(context, property.value)),
    )
  );
}

function isUnboundCipher(context: Context, call: ESTree.CallExpression): boolean {
  const [name] = call.arguments;

  if (!CIPHERS.has(calledName(call)) || name === undefined) return false;

  const algorithm = valueOf(context, name);
  const scope = functionAround(call);

  return (
    (algorithm.type !== "Literal" || AUTHENTICATED.test(String(algorithm.value))) &&
    (scope === null || !someWithin(scope, (inner) => calledName(inner) === "setAAD"))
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
          calledName(call) === "encrypt" &&
          callee.type === "MemberExpression" &&
          [callee.object, valueOf(context, callee.object)].some(
            (node) => nameOf(node) === "subtle",
          ) &&
          algorithm !== undefined &&
          !isBound(context, algorithm);

        if (isUnbound || isUnboundCipher(context, call)) {
          context.report({ node: call, messageId: "unbound" });
        }
      },
    };
  },
});
