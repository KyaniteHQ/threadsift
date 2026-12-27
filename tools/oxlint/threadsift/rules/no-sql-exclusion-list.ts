import { defineRule } from "@oxlint/plugins";

const EXCLUDED = /\bnot\s+in\s*\(\s*'[^']*'\s*,/iu;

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
    return {
      TemplateLiteral(node) {
        if (EXCLUDED.test(node.quasis.map(({ value }) => value.raw).join("?"))) {
          context.report({ node, messageId: "excluded" });
        }
      },
    };
  },
});
