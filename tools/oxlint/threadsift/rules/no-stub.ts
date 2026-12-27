import { defineRule } from "@oxlint/plugins";
import type { ESTree } from "@oxlint/plugins";

const UNWRITTEN = /\b(?:not (?:yet )?implemented|unimplemented|todo)\b/iu;

function textOf(node: ESTree.Node): string {
  if (node.type === "Literal") return typeof node.value === "string" ? node.value : "";

  return node.type === "TemplateLiteral" ? node.quasis.map(({ value }) => value.raw).join(" ") : "";
}

export const noStubRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Refuse a throw that only says the code is not written yet, such as the stub that the fixer of switch-exhaustiveness-check adds for a missing case.",
    },
    messages: {
      stub: "This case throws because nobody wrote it, so the person who meets it gets an internal error. Write what the case does.",
    },
  },
  createOnce(context) {
    return {
      ThrowStatement({ argument }) {
        if (argument.type !== "NewExpression" && argument.type !== "CallExpression") return;

        if (argument.arguments.some((given) => UNWRITTEN.test(textOf(given)))) {
          context.report({ node: argument, messageId: "stub" });
        }
      },
    };
  },
});
