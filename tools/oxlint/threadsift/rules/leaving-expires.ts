import { defineRule } from "@oxlint/plugins";
import type { ESTree } from "@oxlint/plugins";

import type { Node } from "../shared/react-code.ts";
import {
  calleeName,
  functionAround,
  functionOf,
  globalPathOf,
  isEffect,
  listenerOf,
  literalOf,
  mentions,
  names,
  nodesIn,
  reached,
  stateHeldAround,
} from "../shared/react-code.ts";

const LEAVES = /^location\.(?:assign|replace)$/u;
const TIMERS = new Set(["setTimeout", "useAfter"]);
const SETTLED = /done|error|fail|ok$|saved|signed|success/iu;
const RESTS = new Set<unknown>([false, null, "", "idle"]);

function outermost(start: Node): Node | null {
  let owner = functionAround(start);

  for (let next = owner; next !== null; next = functionAround(next)) owner = next;

  return owner;
}

function inFinally(node: Node): boolean {
  for (let at = node; at.parent !== null; at = at.parent) {
    if (at.parent.type === "TryStatement" && at.parent.finalizer === at) return true;
  }

  return false;
}

export const leavingExpiresRule = defineRule({
  meta: {
    type: "problem",
    docs: { description: "Require a way out of a phase that ends when the page leaves." },
    messages: {
      stuck:
        "A navigation that is stopped, refused or answered with 204 leaves the page where it is, and only a page that comes back from the browser cache fires a persisted pageshow. End the leaving phase with a timer too, through useAfter (web/src/base/use-form.ts).",
    },
  },
  createOnce(context) {
    const timed = (set: string, value: string | null): boolean =>
      nodesIn(context, context.sourceCode.ast).some((node) => {
        if (node.type !== "CallExpression") return false;

        const name = calleeName(node) ?? "";

        if (TIMERS.has(name)) {
          return (
            node.arguments.some((each) => value !== null && mentions(context, each, value)) ||
            reached(context, node.arguments).some(
              (each) => each.type === "Identifier" && each.name === set,
            )
          );
        }

        const outside =
          /^use[A-Z]/u.test(name) &&
          !/^use(?:Callback|Effect|LayoutEffect|Memo|Reducer|State)$/u.test(name) &&
          functionOf(context, node.callee) === null;

        return outside && node.arguments.some((each) => names(context, each, set));
      });

    const check = (node: Node): void => {
      const run = functionAround(node);
      const owner = outermost(node);

      if (run === null || owner === null) return;

      const calls = reached(context, [run], { nested: false }).filter(
        (each): each is ESTree.CallExpression => each.type === "CallExpression",
      );
      const held = stateHeldAround(context, node).find(({ set, value, reduces }) => {
        const mine = calls.filter((each) => calleeName(each) === set);
        const rests = (each: ESTree.CallExpression): boolean =>
          !reduces && RESTS.has(literalOf(context, each.arguments[0]));

        return (
          !SETTLED.test(value) &&
          mine.some((each) => !rests(each)) &&
          !mine.some((each) => rests(each) && (each.range[0] > node.range[0] || inFinally(each)))
        );
      });

      if (held !== undefined && !timed(held.set, held.value)) {
        context.report({ node, messageId: "stuck" });
      }
    };

    return {
      AssignmentExpression(node) {
        if (/^location(?:\.href)?$/u.test(globalPathOf(context, node.left))) check(node);
      },
      CallExpression(node) {
        if (LEAVES.test(globalPathOf(context, node.callee))) check(node);

        const listener = listenerOf(context, node, ["pageshow"]);
        const heard = functionOf(context, listener);
        const effect = functionAround(node);

        if (heard === null || effect?.parent?.type !== "CallExpression") return;
        if (!isEffect(effect.parent) || !names(context, heard, "persisted")) return;

        const ends = reached(context, [heard]).flatMap((each) =>
          each.type === "CallExpression" && each.callee.type === "Identifier"
            ? [each.callee.name]
            : [],
        );
        const own = nodesIn(context, effect, { nested: false }).some(
          (each) =>
            each.type === "CallExpression" &&
            each.callee.type === "Identifier" &&
            ends.includes(each.callee.name),
        );
        const held = ends.filter((name) => /^set[A-Z]|^dispatch$|^send$/u.test(name));

        if (held.length > 0 && !own && !held.some((name) => timed(name, null))) {
          context.report({ node, messageId: "stuck" });
        }
      },
    };
  },
});
