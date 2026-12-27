import { defineRule } from "@oxlint/plugins";
import type { ESTree } from "@oxlint/plugins";

const CLAIMS = [
  {
    messageId: "state",
    pattern:
      /^Couldn[’']t (?!confirm|check)[^.]*\b(?:nothing (?:was |has |is )?(?:been )?changed|unchanged|as (?:it|they) (?:was|were)|(?:you|it|they|that)(?:[’'](?:re|s)| are| is) still)\b/u,
  },
  {
    messageId: "duration",
    pattern:
      /\b(?:usually|normally|typically|generally)\b[^.]*\b(?:seconds?|minutes?|hours?|moments?)\b/iu,
  },
  {
    messageId: "restart",
    pattern: /\b[A-Z][A-Z\d]+(?:_[A-Z\d]+)+\b(?=.*\brestart)/su,
  },
] as const;

const HEADING = /(?:^head|Head|^heading|Heading|^title|Title)$/u;
const SENTENCES = /[.!?] +\p{Lu}.*[.!?]$/su;

function writtenIn(node: ESTree.Node): string | null {
  if (node.type === "Literal") return typeof node.value === "string" ? node.value : null;

  return node.type === "TemplateLiteral"
    ? node.quasis.map(({ value }) => value.cooked ?? "").join("#")
    : null;
}

export const interfaceTextRule = defineRule({
  meta: {
    type: "problem",
    docs: { description: "An interface text claims only what the product knows." },
    messages: {
      state:
        "This failure text says what the state is now, but a call whose answer was lost can have succeeded. Say that the result is not confirmed and how to check it, or say only what failed.",
      duration:
        "Nothing measures how long this usually takes, so the text promises what the product cannot know. Leave the duration out, or show a limit that the code enforces.",
      restart:
        "A restart keeps the old value of an environment variable. Say to recreate the container or deploy the Worker.",
      heading:
        "A screen reader lists a heading as one entry, so it holds a short name. Put the sentences in a paragraph under it.",
    },
  },
  createOnce(context) {
    function check(node: ESTree.Node): void {
      const text = writtenIn(node);

      if (text === null) return;

      for (const { messageId, pattern } of CLAIMS) {
        if (pattern.test(text)) context.report({ node, messageId });
      }
    }

    return {
      Literal: check,
      TemplateLiteral: check,
      Property(node) {
        if (node.key.type !== "Identifier" || !HEADING.test(node.key.name)) return;

        if (SENTENCES.test(writtenIn(node.value) ?? "")) {
          context.report({ node: node.value, messageId: "heading" });
        }
      },
    };
  },
});
