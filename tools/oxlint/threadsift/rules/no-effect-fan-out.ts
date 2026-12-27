import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree } from "@oxlint/plugins";

import type { Node } from "../shared/react-code.ts";
import {
  calleeName,
  cleanupOf,
  functionOf,
  isEffect,
  nodesIn,
  pathOf,
  reached,
  valueOf,
} from "../shared/react-code.ts";

const LISTENS = new Set(["addEventListener", "observe", "subscribe"]);
const LASTS = /connect|follow|listen|poll|repeat|stream|sync|tail|watch/iu;
const LOOPS = new Set(["flatMap", "forEach", "map"]);

interface Loop {
  readonly node: Node;
  readonly list: Node;
  readonly body: Node;
}

function loopOf(context: Context, node: Node): Loop | null {
  if (node.type === "ForOfStatement") return { node, list: node.right, body: node.body };

  if (node.type !== "CallExpression" || node.callee.type !== "MemberExpression") return null;

  const [first, second] = node.arguments;
  const name = calleeName(node) ?? "";

  if (name === "from" && first !== undefined && second !== undefined) {
    return { node, list: first, body: functionOf(context, second) ?? second };
  }

  return LOOPS.has(name) && first !== undefined
    ? { node, list: node.callee.object, body: functionOf(context, first) ?? first }
    : null;
}

function isFixed(context: Context, list: Node): boolean {
  const value = valueOf(context, list);

  return (
    value.type === "ArrayExpression" &&
    value.elements.every((each) => each?.type !== "SpreadElement") &&
    value.elements.length > 0
  );
}

function keepsIn(context: Context, { node, body }: Loop): ReadonlyArray<string> {
  const held = node.parent?.type === "VariableDeclarator" ? node.parent.id : null;
  const added = nodesIn(context, body).flatMap((each) =>
    each.type === "CallExpression" &&
    each.callee.type === "MemberExpression" &&
    ["add", "push", "set"].includes(calleeName(each) ?? "")
      ? [pathOf(context, each.callee.object) ?? ""]
      : [],
  );

  return held?.type === "Identifier" ? [held.name, ...added] : added;
}

function takesSignal(context: Context, node: Node): node is ESTree.CallExpression {
  return (
    node.type === "CallExpression" &&
    LASTS.test(calleeName(node) ?? "") &&
    node.arguments.some((each) =>
      nodesIn(context, each, { nested: false }).some((part) =>
        /(?:^|\.)signal$/u.test(pathOf(context, part) ?? ""),
      ),
    )
  );
}

export const noEffectFanOutRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Refuse an effect that starts one task per list element and stops them all in its cleanup.",
    },
    messages: {
      fanOut:
        "This effect starts one task for each element, with no limit on how many run at once, and every change of the list stops and restarts all of them. Give the list to one long-lived scheduler that adds and drops single elements and caps the running ones, as ItemPolling (web/src/store/item-polling.ts) does.",
    },
  },
  createOnce(context) {
    return {
      CallExpression(node) {
        const effect = isEffect(node) ? functionOf(context, node.arguments[0]) : null;
        const cleanup = effect === null ? null : cleanupOf(context, effect);

        const [, uses] = node.arguments;
        const once = uses?.type === "ArrayExpression" && uses.elements.length === 0;

        if (effect === null || cleanup === null || once) return;

        const stopped = new Set(
          reached(context, [cleanup]).flatMap((each) => {
            const loop = loopOf(context, each);

            return loop === null
              ? []
              : nodesIn(context, loop.list).flatMap((part) => pathOf(context, part) ?? []);
          }),
        );
        const outside = nodesIn(context, effect).filter(
          (each) => each.range[0] < cleanup.range[0] || each.range[0] >= cleanup.range[1],
        );

        for (const each of outside) {
          const loop = loopOf(context, each);

          if (loop === null || isFixed(context, loop.list)) continue;

          const work = reached(context, [loop.body]);
          const held = keepsIn(context, loop).some((name) => stopped.has(name));
          const listens = nodesIn(context, loop.body).some((part) =>
            LISTENS.has(calleeName(part) ?? ""),
          );

          if ((held && !listens) || work.some((part) => takesSignal(context, part))) {
            context.report({ node: each, messageId: "fanOut" });
          }
        }
      },
    };
  },
});
