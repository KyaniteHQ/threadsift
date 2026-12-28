import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree } from "@oxlint/plugins";

import { isReference, memberName, valueOf } from "../shared/values.ts";

const EXTRACT_NEXT = /\bjson_extract\(\s*$/iu;
const TEXT = /\bstring\b/u;
const ARROW_AFTER = /^\s*->>/u;
const TYPE_NEXT = /\bcase\b[\s\S]*\bjson_type\(\s*$/iu;
const PATH_AFTER = /^\s*(?:,|->>)\s*(?<path>'[^']*')?(?<rest>[\s\S]*)$/u;
const IS_TEXT = /^\s*\)\s*=\s*'text'/iu;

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

        const typed = new Set<string>();
        let read = "";

        for (const [at, expression] of node.expressions.entries()) {
          const column = columnOf(context, expression);
          const before = node.quasis[at]?.value.raw ?? "";

          read += before;

          if (column === null) continue;

          const after = node.quasis[at + 1]?.value.raw ?? "";
          const { path, rest } = PATH_AFTER.exec(after)?.groups ?? {};
          const given = node.expressions[at + 1];
          const place = `${column} ${path ?? (given === undefined ? "" : context.sourceCode.getText(given))}`;
          const next = path === undefined ? node.quasis[at + 2]?.value.raw : rest;

          if (TYPE_NEXT.test(read) && IS_TEXT.test(next ?? "")) typed.add(place);

          if (!typed.has(place) && (EXTRACT_NEXT.test(before) || ARROW_AFTER.test(after))) {
            context.report({ node: expression, messageId: "untyped", data: { column } });
          }
        }
      },
    };
  },
});
