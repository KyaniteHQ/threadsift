import { defineRule } from "@oxlint/plugins";
import type { ESTree } from "@oxlint/plugins";

import {
  appliesNewest,
  defersIn,
  pageOf,
  startersOf,
  startsPress,
  stateGuards,
  uncountedBy,
} from "../shared/page-state.ts";
import type { Late, Starter } from "../shared/page-state.ts";
import { ownNodesOf } from "../shared/tree-walk.ts";

function nameNode({ fn }: Starter): ESTree.Node {
  return fn.type === "FunctionDeclaration" && fn.id !== null ? fn.id : fn;
}

function looksAgain({ settle }: Late): boolean {
  return settle !== null && ownNodesOf(settle).some(({ type }) => type === "IfStatement");
}

export const pageStateAnswersRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Refuse an answer that writes the state of an Extension page without a look at what happened while the page waited: a second press, a newer read, or an event during a press.",
    },
    messages: {
      start:
        "{{name}} waits and then writes the state of this page, but it does not look at that state before it starts, so it runs beside a press that is still working. Return first when the state is working (deferWhileWorking().defer() keeps an event for later).",
      newest:
        "This answer may be older than the state it replaces. Number the read with newestRequest() (extension/lib/newest-request.ts) before the wait, and write only when isNewest() says so.",
      overtaken:
        "{{other}} can change this state while the press waits, so this answer may be about the state before. Make {{other}} step aside while a press works, and let the press check afterwards whether something changed.",
      uncounted:
        "A refresh that started before this press can write its older answer after the press ends. Call {{counter}}() in the press before it waits, so that isNewest() of the refresh says no.",
      dropped:
        "This event returns while a press works and leaves no trace, so the page keeps showing what the event made untrue. Call defer() before the return, and let the press take() it.",
    },
  },
  createOnce(context) {
    return {
      Program(program) {
        const page = pageOf(program);
        const starters = startersOf(page);
        const blind = starters.filter(({ tests }) => !tests);

        for (const starter of blind) {
          context.report({
            node: nameNode(starter),
            messageId: "start",
            data: { name: starter.name },
          });
        }

        for (const starter of starters) {
          const { name, late, presses } = starter;
          const counter = presses ? uncountedBy(starter, starters) : null;

          if (counter !== null) {
            context.report({ node: nameNode(starter), messageId: "uncounted", data: { counter } });
          }

          const other = blind.find((each) => each.name !== name);

          for (const each of late) {
            if (!presses && !appliesNewest(page, starter, each.node)) {
              context.report({ node: each.node, messageId: "newest" });
            }

            if (presses && other !== undefined && !looksAgain(each)) {
              context.report({
                node: each.node,
                messageId: "overtaken",
                data: { other: other.name },
              });
            }
          }
        }

        if (page.deferrals.size === 0) return;

        for (const fn of page.functions.values()) {
          for (const guard of stateGuards(page, fn)) {
            if (!defersIn(page, guard) && !startsPress(page, fn, guard)) {
              context.report({ node: guard, messageId: "dropped" });
            }
          }
        }
      },
    };
  },
});
