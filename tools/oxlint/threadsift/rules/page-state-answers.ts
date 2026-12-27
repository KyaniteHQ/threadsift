import { defineRule } from "@oxlint/plugins";
import type { ESTree } from "@oxlint/plugins";

import {
  appliesNewest,
  droppedEvents,
  pageOf,
  pressesOf,
  refreshesOf,
  sharesState,
  stepsAside,
} from "../shared/page-state.ts";
import type { FunctionNode } from "../shared/tree-walk.ts";

function nameNode(fn: FunctionNode): ESTree.Node {
  return fn.type === "FunctionDeclaration" && fn.id !== null ? fn.id : fn;
}

export const pageStateAnswersRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Keep the presses, reads and events of an Extension page out of each other's way: one press at a time, no older answer over a newer one, no event lost while a press works.",
    },
    messages: {
      twice:
        "A second press starts this beside the first one, because nothing refuses it while the first waits. Return first when the state says working and set that state before the wait, or disable the button before the wait.",
      start:
        "This read waits and then writes a state that a press also writes, so it runs into a press that is still working. Return first when the state is working (deferWhileWorking().defer() keeps the event for later).",
      newest:
        "This answer may be older than the state it replaces. Number the read with newestRequest() (extension/lib/newest-request.ts) before the wait, and write only when isNewest() says so.",
      uncounted:
        "A read that started before this press can write its older answer after the press ends. Call {{counter}}() in the press before it waits, so that isNewest() of the read says no.",
      dropped:
        "This event returns while a press works and leaves no trace, so the page keeps showing what the event made untrue. Call defer() of deferWhileWorking() before the return, and let the press take() it.",
    },
  },
  createOnce(context) {
    return {
      Program(program) {
        const page = pageOf(program);
        const presses = pressesOf(page);
        const refreshes = refreshesOf(page, presses);

        for (const press of presses) {
          if (!press.guarded) {
            context.report({ node: nameNode(press.fn), messageId: "twice" });
          }

          const counter = refreshes
            .flatMap((each) => (sharesState(page, each, press) ? [...each.counters] : []))
            .find((each) => !press.counters.has(each));

          if (counter !== undefined) {
            context.report({
              node: nameNode(press.fn),
              messageId: "uncounted",
              data: { counter },
            });
          }
        }

        for (const refresh of refreshes) {
          const rival = presses.find((press) => sharesState(page, refresh, press));

          if (rival !== undefined && !stepsAside(page, refresh, rival)) {
            context.report({ node: nameNode(refresh.fn), messageId: "start" });
          }

          for (const late of refresh.late) {
            if (!appliesNewest(page, refresh, late)) {
              context.report({ node: late, messageId: "newest" });
            }
          }
        }

        for (const guard of droppedEvents(page, presses)) {
          context.report({ node: guard, messageId: "dropped" });
        }
      },
    };
  },
});
