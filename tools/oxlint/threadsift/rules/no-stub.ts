import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree } from "@oxlint/plugins";

import { definitionOf } from "../shared/bindings.ts";

const UNWRITTEN =
  /\b(?:not (?:yet )?implemented|(?:implemented|supported|written|wired up) (?:yet|later)|not yet (?:supported|written|wired up)|unimplemented|no implementation|todo|fixme|tbd|coming soon)\b/iu;

function textsIn(context: Context, node: ESTree.Node, depth = 0): ReadonlyArray<string> {
  if (node.type === "Literal") return typeof node.value === "string" ? [node.value] : [];
  if (node.type === "TemplateLiteral") return node.quasis.map(({ value }) => value.raw);

  if (node.type === "BinaryExpression") {
    return [...textsIn(context, node.left, depth), ...textsIn(context, node.right, depth)];
  }

  if (node.type === "NewExpression" || node.type === "CallExpression") {
    return node.arguments.flatMap((given) => textsIn(context, given, depth));
  }

  if (node.type !== "Identifier" || depth > 1) return [];

  const definition = definitionOf(context, node);

  return definition?.node.type === "VariableDeclarator" && definition.node.init !== null
    ? textsIn(context, definition.node.init, depth + 1)
    : [];
}

function rejects({ callee }: ESTree.CallExpression): boolean {
  return (
    callee.type === "MemberExpression" &&
    callee.object.type === "Identifier" &&
    callee.object.name === "Promise" &&
    callee.property.type === "Identifier" &&
    callee.property.name === "reject"
  );
}

export const noStubRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Refuse a failure that only says the code is not written yet, such as the stub that the fixer of switch-exhaustiveness-check adds for a missing case.",
    },
    messages: {
      stub: "This case fails because nobody wrote it, so the person who meets it gets an internal error. Write what the case does.",
    },
  },
  createOnce(context) {
    function judge(node: ESTree.Node): void {
      if (textsIn(context, node).some((text) => UNWRITTEN.test(text))) {
        context.report({ node, messageId: "stub" });
      }
    }

    return {
      ThrowStatement({ argument }) {
        judge(argument);
      },
      CallExpression(node) {
        if (rejects(node)) judge(node);
      },
    };
  },
});
