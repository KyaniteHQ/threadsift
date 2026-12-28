import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree } from "@oxlint/plugins";

import { definitionOf } from "../shared/bindings.ts";
import { calledMethod, FUNCTIONS } from "../shared/tree.ts";

const REPLACERS: ReadonlySet<string | null> = new Set(["replace", "replaceAll"]);

const ENCODERS: ReadonlySet<string> = new Set(["encodeURIComponent", "encodeURI"]);

const CONSTANT_NAME = /^[A-Z][A-Z\d_]*$/u;

function isWritten(context: Context, value: ESTree.Expression): boolean {
  if (FUNCTIONS.has(value.type) || value.type === "Literal") return true;

  if (value.type === "TemplateLiteral") return value.expressions.length === 0;

  if (value.type === "TaggedTemplateExpression") return value.quasi.expressions.length === 0;

  if (value.type === "ConditionalExpression") {
    return isWritten(context, value.consequent) && isWritten(context, value.alternate);
  }

  if (value.type !== "Identifier") return false;

  const definition = definitionOf(context, value);

  if (definition === null) return ENCODERS.has(value.name);

  if (definition.type === "ImportBinding") return CONSTANT_NAME.test(value.name);

  const { node, parent } = definition;

  if (FUNCTIONS.has(node.type)) return definition.type === "FunctionName";

  return (
    node.type === "VariableDeclarator" &&
    parent?.type === "VariableDeclaration" &&
    parent.kind === "const" &&
    node.init !== null &&
    isWritten(context, node.init)
  );
}

export const literalReplacementRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Require the replacement of replace() and replaceAll() to be text written in this module or a function.",
    },
    messages: {
      computed:
        "replace() reads $&, $1, $` and $' in its replacement text as commands, so a value that holds a $ writes other text. Pass a function that returns the value: replaceAll(pattern, () => value).",
    },
  },
  createOnce(context) {
    return {
      CallExpression(call) {
        const [, replacement, ...others] = call.arguments;

        if (!REPLACERS.has(calledMethod(call)) || others.length > 0) return;

        if (replacement === undefined || replacement.type === "SpreadElement") return;

        if (!isWritten(context, replacement)) {
          context.report({ node: replacement, messageId: "computed" });
        }
      },
    };
  },
});
