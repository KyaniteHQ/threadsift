import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree } from "@oxlint/plugins";

import { isReference, textOf, valueOf } from "../shared/values.ts";

const ESCAPED = /\\u\{([\dA-Fa-f]+)\}|\\u([\dA-Fa-f]{4})/gu;
const WHOLE_TEXT = /^\^[\s\S]*\$$/u;
const LETTER_CLASS = /\[(?:[^\]\\]|\\[\s\S])*(?:a-z|A-Z|\\w)/u;
const WHOLE_WORD = /^\^\\w[*+{]/u;
const RUN_OF_LETTERS = /\\p\{(?:L|Letter|Alphabetic)\}(?:[^\]\\]|\\[\s\S])*\]+[*+{]/u;
const EVERY_MARK = /\\p\{(?:M|Mark)\}/u;
const BRACKET_IN_CLASS = /\[(?:[^\]\\]|\\[\s\S])*\[/u;

const LETTERS = [LETTER_CLASS, WHOLE_WORD];

type Fault = "fold" | "marks" | "composed";

function decoded(pattern: string): string {
  return pattern.replaceAll(ESCAPED, (_escape, long?: string, short?: string) =>
    String.fromCodePoint(Number.parseInt(long ?? short ?? "0", 16)),
  );
}

function missesDecomposed(pattern: string): boolean {
  const characters = decoded(pattern);

  return Array.from(characters).some((character) => {
    const [, ...marks] = character.normalize("NFD");

    return marks.length > 0 && !marks.some((mark) => characters.includes(mark));
  });
}

function isSchemaCheck(node: ESTree.Node): boolean {
  const { parent } = node;

  return (
    parent?.type === "CallExpression" &&
    parent.callee.type === "MemberExpression" &&
    parent.callee.property.type === "Identifier" &&
    parent.callee.property.name === "regex"
  );
}

function checksSchema(context: Context, node: ESTree.Node): boolean {
  if (isSchemaCheck(node)) return true;

  const { parent } = node;

  return (
    parent?.type === "VariableDeclarator" &&
    context.sourceCode
      .getDeclaredVariables(parent)
      .some(({ references }) => references.some(({ identifier }) => isSchemaCheck(identifier)))
  );
}

function faultsOf(pattern: string, flags: string): ReadonlyArray<Fault> {
  const unicode = /[uv]/u.test(flags);
  const marks = EVERY_MARK.test(pattern);
  const faults: Array<Fault> = [];

  if (
    unicode &&
    flags.includes("i") &&
    WHOLE_TEXT.test(pattern) &&
    LETTERS.some((each) => each.test(pattern))
  ) {
    faults.push("fold");
  }

  if (RUN_OF_LETTERS.test(pattern) && !marks) faults.push("marks");
  if (!marks && missesDecomposed(pattern)) faults.push("composed");

  return faults;
}

function patternOf(context: Context, node: ESTree.Node): string | null {
  const at = valueOf(context, node);

  return at.type === "TaggedTemplateExpression" && at.quasi.expressions.length === 0
    ? (at.quasi.quasis[0]?.value.raw ?? null)
    : textOf(context, at);
}

export const regexLettersRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Refuse a regular expression that reads letters wrongly: Unicode case folding in a check of ASCII letters, letters without their combining marks, a composed letter without its decomposed form, and an unescaped bracket inside a class of a schema pattern.",
    },
    messages: {
      fold: "With the i and u flags together, [a-z] also matches the Kelvin sign and the long s. Write both cases, [A-Za-z], and drop the i flag.",
      marks: String.raw`\p{L} without \p{M} splits Thai and Devanagari words and decomposed letters at their combining marks. Add \p{M} where a word goes on.`,
      composed: String.raw`This pattern names a composed letter, and the same letter written as a base letter and a combining mark does not match. Name the decomposed form too, or \p{M}.`,
      sets: "This pattern reaches others through a JSON schema, and some Provider parsers read an unescaped [ inside a class as a nested class. Escape [ and ] inside the class.",
    },
  },
  createOnce(context) {
    function check(node: ESTree.Node, pattern: string, flags: string): void {
      if (flags.includes("u") && BRACKET_IN_CLASS.test(pattern) && checksSchema(context, node)) {
        context.report({ node, messageId: "sets" });
      }

      for (const messageId of faultsOf(pattern, flags)) context.report({ node, messageId });
    }

    function checkBuilt(node: ESTree.CallExpression | ESTree.NewExpression): void {
      const [pattern, flags] = node.arguments;

      if (!isReference(node.callee) || node.callee.name !== "RegExp" || pattern === undefined) {
        return;
      }

      const source = patternOf(context, pattern);

      if (source !== null) {
        check(node, source, flags === undefined ? "" : (textOf(context, flags) ?? ""));
      }
    }

    return {
      Literal(node) {
        if ("regex" in node) check(node, node.regex.pattern, node.regex.flags);
      },
      CallExpression: checkBuilt,
      NewExpression: checkBuilt,
    };
  },
});
