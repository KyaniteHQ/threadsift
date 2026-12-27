import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree } from "@oxlint/plugins";

import { valueOf } from "../shared/browser-names.ts";
import {
  bodyNodes,
  calledName,
  functionAround,
  isBefore,
  memberName,
  textOf,
} from "../shared/node-walk.ts";
import type { Node } from "../shared/node-walk.ts";

const NEAREST = /block:\s*["']nearest["']/u;

const OFFSET = /\boffsetTop\b|getBoundingClientRect/u;

const PANE = /pane|reader|scroller|slot|window/iu;

function isPane(context: Context, scroll: Node): boolean {
  return scroll.type === "MemberExpression" && PANE.test(textOf(context, scroll.object));
}

function jumpTarget(context: Context, call: ESTree.CallExpression): Node | null {
  const [options] = call.arguments;
  const text = options === undefined ? "" : textOf(context, valueOf(context, options));

  if (calledName(call) === "scrollIntoView") return NEAREST.test(text) ? null : call;

  return calledName(call) === "scrollTo" && isPane(context, call.callee) && OFFSET.test(text)
    ? call
    : null;
}

function isAnnounced(jump: Node): boolean {
  const owner = functionAround(jump);

  return (
    owner !== null &&
    bodyNodes(owner).some(
      (node) =>
        node.type === "CallExpression" &&
        calledName(node) === "announceNavigation" &&
        isBefore(node, jump),
    )
  );
}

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
        const target = jumpTarget(context, call);

        if (target !== null && !isAnnounced(call)) {
          context.report({ node: call, messageId: "silent" });
        }
      },
      AssignmentExpression(assignment) {
        if (
          memberName(assignment.left) === "scrollTop" &&
          isPane(context, assignment.left) &&
          OFFSET.test(textOf(context, assignment.right)) &&
          !isAnnounced(assignment)
        ) {
          context.report({ node: assignment, messageId: "silent" });
        }
      },
    };
  },
});
