import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree } from "@oxlint/plugins";

import { isReference, memberName, valueOf } from "../shared/values.ts";

const EXTRACT_NEXT = /\bjson_extract\(\s*$/iu;
const TEXT = /\bstring\b/u;
const ARROW_AFTER = /^\s*->>/u;
const TYPE_NEXT = /\bjson_type\(\s*$/iu;

function columnOf(context: Context, node: ESTree.Expression): string | null {
  const at = valueOf(context, node);

  return at.type === "MemberExpression" && isReference(at.object) && memberName(at) !== null
    ? at.object.name + "." + memberName(at)
    : null;
}

export const typedJsonExtractRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Require json_type beside json_extract of a stored column that the code reads as text, because stored JSON can hold another type there.",
    },
    messages: {
      untyped:
        "This reads {{column}} as text, but json_extract gives a number for a stored number, which node:sqlite can refuse or round, and it fails on text that is not JSON. Guard it in the same statement: case when json_valid(column) and json_type(column, path) = 'text' then json_extract(column, path) end.",
    },
  },
  createOnce(context) {
    return {
      TaggedTemplateExpression({ quasi: node, typeArguments }) {
        const types =
          typeArguments === null || typeArguments === undefined
            ? ""
            : context.sourceCode.getText(typeArguments);

        if (!TEXT.test(types)) return;

        const reads = node.expressions.map((expression, at) => ({
          expression,
          column: columnOf(context, expression),
          before: node.quasis[at]?.value.raw ?? "",
          after: node.quasis[at + 1]?.value.raw ?? "",
        }));
        const typed = new Set(
          reads.flatMap(({ column, before }) => (TYPE_NEXT.test(before) ? [column] : [])),
        );

        for (const { expression, column, before, after } of reads) {
          if (column === null || typed.has(column)) continue;

          if (EXTRACT_NEXT.test(before) || ARROW_AFTER.test(after)) {
            context.report({ node: expression, messageId: "untyped", data: { column } });
          }
        }
      },
    };
  },
});
