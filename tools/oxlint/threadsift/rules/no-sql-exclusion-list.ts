import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree } from "@oxlint/plugins";

import { importedName, sourceOf, sqlText } from "../shared/const-source.ts";

const NOT_IN = /\bnot\s+in\s*\(+\s*'/iu;

const NOT_OF_IN = /\bnot\s*\(\s*[^()]*\bin\s*\(+\s*'/iu;

const TWO_DIFFER = /(?<column>[\w."]+)\s*(?:<>|!=)\s*'[^']*'\s+and\s+\k<column>\s*(?:<>|!=)\s*'/iu;

function excludes(text: string): boolean {
  return NOT_IN.test(text) || NOT_OF_IN.test(text) || TWO_DIFFER.test(text);
}

function holdsTexts(context: Context, node: ESTree.Node): boolean {
  const list = sourceOf(context, node);

  return (
    list.type === "ArrayExpression" &&
    list.elements.some(
      (element) => element?.type === "Literal" && typeof element.value === "string",
    )
  );
}

export const noSqlExclusionListRule = defineRule({
  meta: {
    type: "problem",
    docs: { description: "Refuse an SQL condition that names a set of states by what it is not." },
    messages: {
      excluded:
        "A state that this list forgets counts as a member of the set without a word. Name the states that belong to it, in one list that every reader of the set shares (listed() in src/core/schema/schema-checks.ts).",
    },
  },
  createOnce(context) {
    const calledAs = (node: ESTree.Node): string =>
      node.type === "CallExpression" && node.callee.type === "Identifier"
        ? importedName(context, node.callee)
        : "";

    const differingColumn = (node: ESTree.Node): ReadonlyArray<string> => {
      if (node.type !== "CallExpression") return [];

      const [first] = node.arguments;
      const compared =
        calledAs(node) === "not" && first?.type === "CallExpression" && calledAs(first) === "eq"
          ? first
          : node;

      if (compared === node && calledAs(node) !== "ne") return [];

      const [column, value] = compared.arguments;

      return column !== undefined && value?.type === "Literal" && typeof value.value === "string"
        ? [context.sourceCode.getText(column)]
        : [];
    };

    return {
      TemplateLiteral(node) {
        if (excludes(sqlText(context, node))) context.report({ node, messageId: "excluded" });
      },
      Literal(node) {
        if (typeof node.value === "string" && excludes(node.value)) {
          context.report({ node, messageId: "excluded" });
        }
      },
      CallExpression(node) {
        const name = calledAs(node);
        const [first, second] = node.arguments;
        const isInverted =
          name === "not" && first?.type === "CallExpression" && calledAs(first) === "inArray";
        const list = isInverted ? first.arguments[1] : second;
        const columns =
          name === "and" ? node.arguments.flatMap((part) => differingColumn(part)) : [];

        if (
          new Set(columns).size < columns.length ||
          ((isInverted || name === "notInArray") && list !== undefined && holdsTexts(context, list))
        ) {
          context.report({ node, messageId: "excluded" });
        }
      },
    };
  },
});
