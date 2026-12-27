import { defineRule } from "@oxlint/plugins";

const CAST = /\bcast\s*\(/giu;

const TO_INTEGER = /\bas\s+integer\s*$/iu;

const ARITHMETIC = /[*/]/u;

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

function outsideParentheses(text: string): string {
  let depth = 0;
  let kept = "";

  for (const character of text) {
    if (character === ")") depth -= 1;
    if (depth === 0) kept += character;
    if (character === "(") depth += 1;
  }

  return kept;
}

function truncates(text: string): boolean {
  return [...text.matchAll(CAST)].some((match) => {
    const cast = argumentFrom(text, match.index + match[0].length);

    return TO_INTEGER.test(cast) && ARITHMETIC.test(outsideParentheses(cast));
  });
}

export const roundedSqlCastRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description: "Refuse a cast of a calculated SQL value to an integer without round().",
    },
    messages: {
      truncated:
        "SQLite cuts the fraction off in this cast, and a product of floating-point numbers often lies just under the whole number, so the result is 1 too small. Write cast(round(...) as integer). For the current time use DATABASE_NOW (src/core/kernel/sql-expressions.ts).",
    },
  },
  createOnce(context) {
    return {
      TemplateLiteral(node) {
        const text = node.quasis.map(({ value }) => value.raw).join("?");

        if (truncates(text)) context.report({ node, messageId: "truncated" });
      },
    };
  },
});
