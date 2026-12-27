import { defineRule } from "@oxlint/plugins";
import type { Context } from "@oxlint/plugins";

import type { Node } from "../shared/react-code.ts";
import { calleeName, globalPathOf, mentions, plain, valueOf } from "../shared/react-code.ts";

const TOGETHER_MAX = 2;
const READS = /^(?:fetch|get|list|load|query|read|request)(?=[A-Z]|$)/u;

function reads(context: Context, node: Node): boolean {
  const call = valueOf(context, node);

  return (
    (call.type === "CallExpression" &&
      (READS.test(calleeName(call) ?? "") ||
        call.arguments.some((each) => each.type === "Identifier" && READS.test(each.name)))) ||
    (call.type === "MemberExpression" &&
      call.property.type === "Identifier" &&
      call.property.name === "settled")
  );
}

function awaitedRead(context: Context, statement: Node | undefined): Node | null {
  const [declared] = statement?.type === "VariableDeclaration" ? statement.declarations : [];
  if (!declared?.init) return null;

  const given = plain(declared.init);

  return given.type === "AwaitExpression" && reads(context, given.argument) ? declared.id : null;
}

export const noWaitForSlowestRule = defineRule({
  meta: {
    type: "problem",
    docs: { description: "Refuse a screen that waits for many reads at once." },
    messages: {
      slowest:
        "The screen stays empty until the slowest of these {{count}} reads has answered. Start each read on its own and show each part when its own answer arrives.",
    },
  },
  createOnce(context) {
    return {
      BlockStatement({ body }) {
        let run: Array<{ readonly name: string; readonly statement: Node }> = [];

        for (const statement of [...body, undefined]) {
          const name = awaitedRead(context, statement);
          const next = statement ?? null;
          const alone = next !== null && !run.some((each) => mentions(context, next, each.name));

          if (next !== null && name !== null && alone) {
            run.push({ name: name.type === "Identifier" ? name.name : "", statement: next });

            continue;
          }

          const [first] = run;

          if (first !== undefined && run.length > TOGETHER_MAX) {
            context.report({
              node: first.statement,
              messageId: "slowest",
              data: { count: String(run.length) },
            });
          }

          run = [];
        }
      },
      CallExpression(node) {
        const [given] = node.arguments;

        if (
          given === undefined ||
          !/^Promise\.all(?:Settled)?$/u.test(globalPathOf(context, node.callee))
        ) {
          return;
        }

        const list = valueOf(context, given);
        const count =
          list.type === "ArrayExpression"
            ? list.elements.filter((each) => each !== null && reads(context, each)).length
            : 0;

        if (count > TOGETHER_MAX) {
          context.report({ node, messageId: "slowest", data: { count: String(count) } });
        }
      },
    };
  },
});
