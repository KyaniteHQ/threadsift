import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree } from "@oxlint/plugins";

const MOST_MODULES = 2;

const GUARDED = "bestEffort";

function stepName(statement: ESTree.Node): ESTree.IdentifierReference | null {
  if (
    statement.type !== "ExpressionStatement" ||
    statement.expression.type !== "AwaitExpression" ||
    statement.expression.argument.type !== "CallExpression"
  ) {
    return null;
  }

  const { callee } = statement.expression.argument;

  return callee.type === "Identifier" && callee.name !== GUARDED ? callee : null;
}

function importedFrom(context: Context, name: ESTree.IdentifierReference): string | null {
  const [definition] =
    context.sourceCode.getScope(name).references.find(({ identifier }) => identifier === name)
      ?.resolved?.defs ?? [];

  return definition?.type === "ImportBinding" && definition.parent?.type === "ImportDeclaration"
    ? definition.parent.source.value
    : null;
}

export const independentStepsRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Refuse a row of awaited steps of several modules in which one failure skips the rest.",
    },
    messages: {
      row: "When one of these steps throws, the later ones do not run, although each belongs to another module. Run each step on its own, report its failure and go on, as sweep() does (src/core/compose/sweep.ts), or with bestEffort.",
    },
  },
  createOnce(context) {
    return {
      BlockStatement(node) {
        const steps = node.body.flatMap((statement) => stepName(statement) ?? []);
        const [first] = steps;
        const modules = new Set(steps.flatMap((name) => importedFrom(context, name) ?? []));

        if (modules.size > MOST_MODULES && first !== undefined) {
          context.report({ node: first, messageId: "row" });
        }
      },
    };
  },
});
