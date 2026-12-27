import { defineRule } from "@oxlint/plugins";

import { bodyNodes, calledName, functionAround, isBefore, textOf } from "../shared/node-walk.ts";

const NEAREST = /block:\s*["']nearest["']/u;

export const announcedJumpRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Refuse a jump to an element that the reading place does not hear of: a place restored late then scrolls the person back.",
    },
    messages: {
      silent:
        'The Reader can restore the saved place after this jump and undo it. Jump with scrollInto from web/src/reader/jump-to-comments.ts, or call announceNavigation(element) first. A scroll that only keeps an element in view passes block: "nearest".',
    },
    schema: [],
  },
  createOnce(context) {
    return {
      CallExpression(call) {
        if (calledName(call) !== "scrollIntoView") return;

        const [options] = call.arguments;

        if (options !== undefined && NEAREST.test(textOf(context, options))) return;

        const owner = functionAround(call);
        const announced =
          owner !== null &&
          bodyNodes(owner).some(
            (node) =>
              node.type === "CallExpression" &&
              calledName(node) === "announceNavigation" &&
              isBefore(node, call),
          );

        if (!announced) context.report({ node: call, messageId: "silent" });
      },
    };
  },
});
