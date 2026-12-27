import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree } from "@oxlint/plugins";

import { definitionOf } from "../shared/bindings.ts";

const TEXT_MODULE = /(?:^|[/-])text\.ts$/u;

function isReference(node: ESTree.Node): node is ESTree.IdentifierReference {
  return node.type === "Identifier";
}

function isInterfaceText(context: Context, node: ESTree.Node): boolean {
  let at: ESTree.Node = node;

  while (at.type === "MemberExpression") at = at.object;

  if (!isReference(at) || !/^[A-Z][A-Z\d_]*$/u.test(at.name)) return false;

  const definition = definitionOf(context, at);

  return (
    definition?.type === "ImportBinding" &&
    definition.parent?.type === "ImportDeclaration" &&
    TEXT_MODULE.test(definition.parent.source.value)
  );
}

function isNothing(node: ESTree.Node): boolean {
  return (
    (node.type === "Literal" && node.value === null) ||
    (node.type === "Identifier" && node.name === "undefined")
  );
}

export const noTextComparisonRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description: "No decision rests on an interface text, which a person can type or reword.",
    },
    messages: {
      compared:
        "This decides by comparing a value with an interface text. A person can type the same words, and a reworded text breaks the check. Compare a field that states the fact, such as a kind, a flag or an id.",
    },
  },
  createOnce(context) {
    return {
      BinaryExpression(node) {
        if (
          /^[!=]==?$/u.test(node.operator) &&
          !isNothing(node.left) &&
          !isNothing(node.right) &&
          (isInterfaceText(context, node.left) || isInterfaceText(context, node.right))
        ) {
          context.report({ node, messageId: "compared" });
        }
      },
      SwitchCase(node) {
        if (node.test !== null && isInterfaceText(context, node.test)) {
          context.report({ node, messageId: "compared" });
        }
      },
      CallExpression(node) {
        const { callee, arguments: args } = node;

        if (
          callee.type === "MemberExpression" &&
          callee.property.type === "Identifier" &&
          /^(?:includes|startsWith|endsWith|indexOf|has)$/u.test(callee.property.name) &&
          args.some((argument) => isInterfaceText(context, argument))
        ) {
          context.report({ node, messageId: "compared" });
        }
      },
    };
  },
});
