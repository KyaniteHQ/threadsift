import { defineRule } from "@oxlint/plugins";

import { sqlText } from "../shared/const-source.ts";

const CAST = /\bcast\s*\(/giu;

const TO_INTEGER = /\bas\s+(?:big)?int(?:eger)?\s*$/iu;

const FRACTIONS = /\*|\/[\s\S]*\d\.\d|\d\.\d[\s\S]*\//u;

const QUOTED = /'(?:[^']|'')*'/gu;

const PASSES_ON =
  /(?:^|[^\w\s]|\b(?:coalesce|ifnull|iif|min|max|abs|sum|avg|total|then|else|when|and|or|not))\s*$/iu;

function argumentFrom(text: string, start: number): string {
  let depth = 1;
  let at = start;

  while (at < text.length && depth > 0) {
    if (text[at] === "(") depth += 1;
    if (text[at] === ")") depth -= 1;
    at += 1;
  }

  return text.slice(start, at - 1);
}

function withoutInnerCalls(text: string): string {
  let kept = "";
  let at = 0;

  while (at < text.length) {
    const character = text.charAt(at);

    if (character === "(" && !PASSES_ON.test(kept)) {
      at += argumentFrom(text, at + 1).length + 2;
      kept += "()";
    } else {
      kept += character;
      at += 1;
    }
  }

  return kept;
}

function truncates(text: string): boolean {
  const code = text.replaceAll(QUOTED, "''");

  return [...code.matchAll(CAST)].some((match) => {
    const cast = argumentFrom(code, match.index + match[0].length);

    return TO_INTEGER.test(cast) && FRACTIONS.test(withoutInnerCalls(cast));
  });
}

export const roundedSqlCastRule = defineRule({
  meta: {
    type: "problem",
    docs: { description: "Refuse a cast of a calculated SQL value to an integer without round()." },
    messages: {
      truncated:
        "SQLite cuts the fraction off in this cast, and a product of floating-point numbers often lies just under the whole number, so the result is 1 too small. Write cast(round(...) as integer). For the current time use DATABASE_NOW (src/core/kernel/sql-expressions.ts).",
    },
  },
  createOnce(context) {
    return {
      TemplateLiteral(node) {
        if (truncates(sqlText(context, node))) context.report({ node, messageId: "truncated" });
      },
      Literal(node) {
        if (typeof node.value === "string" && truncates(node.value)) {
          context.report({ node, messageId: "truncated" });
        }
      },
    };
  },
});
