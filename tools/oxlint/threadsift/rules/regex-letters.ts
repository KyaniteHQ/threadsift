import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree } from "@oxlint/plugins";

import { isReference, memberName, textOf, usesOf, valueOf } from "../shared/values.ts";

const ESCAPED = /\\u\{([\dA-Fa-f]+)\}|\\u([\dA-Fa-f]{4})/gu;
const WHOLE_TEXT = /^\^[\s\S]*\$$/u;
const LETTER_CLASS = /\[(?:[^\]\\]|\\[\s\S])*(?:a-z|A-Z|\\w)/u;
const WHOLE_WORD = /^\^\\w[*+{]/u;
const REPEATED = /(\[(?:[^\]\\]|\\[\s\S])*\]+|\\[pP]\{[^}]*\})(?:[*+]|\{\d+,)/gu;
const LETTER = /\\[pP]\{(?:L|Letter|Alphabetic)\}/u;
const EVERY_MARK = /\\p\{(?:M|Mark)\}/u;
const BRACKET_IN_CLASS = /\[(?:[^\]\\]|\\[\s\S])*\[/u;

const ESCAPE = /\\([\s\S])/gu;

const COMPOSED_FORMS = new Set(["NFC", "NFKC"]);

const LETTERS = [LETTER_CLASS, WHOLE_WORD];

function withoutEscapedBrackets(pattern: string): string {
  return pattern.replaceAll(ESCAPE, (escape, character: string) =>
    "[]".includes(character) ? "." : escape,
  );
}

function runsPastMarks(pattern: string): boolean {
  return [...pattern.matchAll(REPEATED)].some(
    ([, atom = ""]) => LETTER.test(atom) && !EVERY_MARK.test(atom),
  );
}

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

function isComposed(context: Context, node: ESTree.Node): boolean {
  const at = valueOf(context, node);

  if (at.type !== "CallExpression" || at.callee.type !== "MemberExpression") return false;

  const [form] = at.arguments;

  return (
    (memberName(at.callee) === "normalize" &&
      (form === undefined || COMPOSED_FORMS.has(textOf(context, form) ?? ""))) ||
    isComposed(context, at.callee.object)
  );
}

function readsComposed(context: Context, use: ESTree.Node): boolean {
  const { parent } = use;

  if (parent?.type === "CallExpression") {
    return parent.callee.type === "MemberExpression" && isComposed(context, parent.callee.object);
  }

  const call = parent?.type === "MemberExpression" ? parent.parent : null;
  const text = call?.type === "CallExpression" ? call.arguments[0] : undefined;

  return text !== undefined && isComposed(context, text);
}

function onlyReadsComposed(context: Context, node: ESTree.Node): boolean {
  const { parent } = node;

  if (parent?.type !== "VariableDeclarator" || parent.id.type !== "Identifier") {
    return readsComposed(context, node);
  }

  const uses = usesOf(context, parent.id);

  return uses.length > 0 && uses.every((use) => readsComposed(context, use));
}

function faultsOf(written: string, flags: string): ReadonlyArray<Fault> {
  const pattern = withoutEscapedBrackets(written);
  const unicode = /[uv]/u.test(flags);
  const faults: Array<Fault> = [];

  if (
    unicode &&
    flags.includes("i") &&
    WHOLE_TEXT.test(pattern) &&
    LETTERS.some((each) => each.test(pattern))
  ) {
    faults.push("fold");
  }

  if (runsPastMarks(pattern)) faults.push("marks");
  if (!EVERY_MARK.test(pattern) && missesDecomposed(pattern)) faults.push("composed");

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
      composed: String.raw`This pattern names a composed letter, and the same letter written as a base letter and a combining mark does not match. Normalize the text to NFC first, or name the decomposed form too, or \p{M}.`,
      sets: "This pattern reaches others through a JSON schema, and some Provider parsers read an unescaped [ inside a class as a nested class. Escape [ and ] inside the class and use the v flag, which requires the escape.",
    },
  },
  createOnce(context) {
    function check(node: ESTree.Node, pattern: string, flags: string): void {
      if (
        flags.includes("u") &&
        BRACKET_IN_CLASS.test(withoutEscapedBrackets(pattern)) &&
        checksSchema(context, node)
      ) {
        context.report({ node, messageId: "sets" });
      }

      for (const messageId of faultsOf(pattern, flags)) {
        if (messageId === "composed" && onlyReadsComposed(context, node)) continue;

        context.report({ node, messageId });
      }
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
