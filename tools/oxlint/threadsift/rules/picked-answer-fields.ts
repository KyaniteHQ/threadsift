import { defineRule } from "@oxlint/plugins";

import { calledMember } from "../shared/tree-walk.ts";

const WHOLE_ANSWER = /ResponseSchema$/u;

export const pickedAnswerFieldsRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Refuse reading an answer of the Instance with the schema of the whole answer: an Instance older than the Extension leaves out newer fields, and the answer then counts as broken.",
    },
    messages: {
      whole:
        "{{name}} asks for every field that today's Instance sends, and an older Instance does not send them all, so the Extension reads its answer as a failure. Ask only for what is used here: {{name}}.pick({ ... }).",
    },
  },
  createOnce(context) {
    return {
      Identifier(node) {
        const { parent } = node;

        if (!WHOLE_ANSWER.test(node.name) || parent.type === "ImportSpecifier") return;

        const picks =
          parent.type === "MemberExpression" &&
          parent.object === node &&
          parent.parent.type === "CallExpression" &&
          calledMember(parent.parent) === "pick";

        if (!picks) context.report({ node, messageId: "whole", data: { name: node.name } });
      },
    };
  },
});
