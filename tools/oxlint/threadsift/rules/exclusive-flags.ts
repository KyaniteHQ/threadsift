import { defineRule } from "@oxlint/plugins";
import type { Context } from "@oxlint/plugins";

import type { Node } from "../shared/react-code.ts";
import {
  calleeName,
  exits,
  functionOf,
  isBooleanState,
  literalOf,
  reached,
  stateHeldAround,
} from "../shared/react-code.ts";

type Branch = ReadonlyArray<Node>;

const ACTIVITY = /busy|hidden|loading|open|pending|running|saving|sending|shown|visible|working/iu;

interface Written {
  readonly set: string;
  readonly node: Node;
}

function writesOf(context: Context, branch: Branch, to: boolean): ReadonlyArray<Written> {
  return reached(context, branch, { nested: false }).flatMap((node) =>
    node.type === "CallExpression" && literalOf(context, node.arguments[0]) === to
      ? [{ set: calleeName(node) ?? "", node }]
      : [],
  );
}

function siblingsOf(node: Node): Branch {
  return node.parent?.type === "BlockStatement" ? node.parent.body : [];
}

function before(node: Node): Branch {
  const siblings = siblingsOf(node);

  return siblings.slice(
    0,
    siblings.findIndex(({ range }) => range[0] === node.range[0]),
  );
}

function after(node: Node): Branch {
  const siblings = siblingsOf(node);

  return siblings.slice(siblings.findIndex(({ range }) => range[0] === node.range[0]) + 1);
}

export const exclusiveFlagsRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Refuse a branch that raises one outcome flag and leaves the flag of the other outcome up.",
    },
    messages: {
      left: "This branch raises {{raised}} and leaves {{other}}, which the other branch raises, so both can be true at once. Hold the outcome in one state with a kind for each case.",
    },
  },
  createOnce(context) {
    const compare = (node: Node, one: Branch, other: Branch, always: Branch): void => {
      const flags = new Map(
        stateHeldAround(context, node)
          .filter((flag) => isBooleanState(flag) && !ACTIVITY.test(flag.value))
          .map(({ set, value }) => [set, value]),
      );

      if (flags.size < 2) return;

      const cleared = writesOf(context, always, false);

      for (const [mine, theirs] of [
        [one, other],
        [other, one],
      ] as const) {
        const lowered = new Set(
          [...cleared, ...writesOf(context, mine, false)].map(({ set }) => set),
        );
        const rivals = writesOf(context, theirs, true).map(({ set }) => set);

        for (const { set, node: raise } of writesOf(context, mine, true)) {
          const raised = flags.get(set);
          const rival = rivals.find(
            (each) => each !== set && flags.has(each) && !lowered.has(each),
          );
          const left = rival === undefined ? undefined : flags.get(rival);

          if (raised !== undefined && left !== undefined) {
            context.report({ node: raise, messageId: "left", data: { raised, other: left } });
          }
        }
      }
    };

    return {
      TryStatement(node) {
        if (node.handler === null) return;

        const always = node.finalizer === null ? before(node) : [...before(node), node.finalizer];

        compare(node, [node.block], [node.handler.body], always);
      },
      IfStatement(node) {
        const other = node.alternate === null ? after(node) : [node.alternate];

        if (node.alternate !== null || exits(node.consequent)) {
          compare(node, [node.consequent], other, before(node));
        }
      },
      CallExpression(node) {
        const [accept, reject] = node.arguments;
        const name = calleeName(node);
        const whole = node.callee.type === "MemberExpression" ? node.callee.object : null;
        const settled =
          name === "catch" && whole?.type === "CallExpression" && calleeName(whole) === "then"
            ? whole.arguments[0]
            : accept;
        const refused = name === "catch" ? accept : reject;
        const one = functionOf(context, settled);
        const other = functionOf(context, refused);

        if ((name !== "then" && name !== "catch") || one === null || other === null) return;

        let statement: Node = node;

        while (statement.parent !== null && statement.parent.type !== "BlockStatement") {
          statement = statement.parent;
        }

        compare(node, [one], [other], before(statement));
      },
    };
  },
});
