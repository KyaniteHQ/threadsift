import { defineRule } from "@oxlint/plugins";
import type { Context } from "@oxlint/plugins";

import type { Node } from "../shared/react-code.ts";
import { calleeName, nodesIn, stateHeldAround } from "../shared/react-code.ts";

interface Written {
  readonly set: string;
  readonly node: Node;
}

function writesOf(context: Context, branch: Node, to: boolean): ReadonlyArray<Written> {
  return nodesIn(context, branch, { nested: false }).flatMap((node) => {
    const [value] = node.type === "CallExpression" ? node.arguments : [];

    return value?.type === "Literal" && value.value === to
      ? [{ set: calleeName(node) ?? "", node }]
      : [];
  });
}

function loweredBefore(context: Context, node: Node): ReadonlyArray<Written> {
  const body: ReadonlyArray<Node> = node.parent?.type === "BlockStatement" ? node.parent.body : [];

  return body.slice(0, body.indexOf(node)).flatMap((each) => writesOf(context, each, false));
}

function compare(context: Context, node: Node, one: Node, other: Node): void {
  const flags = new Map(
    stateHeldAround(context, node)
      .filter(({ initial }) => initial?.type === "Literal" && typeof initial.value === "boolean")
      .map(({ set, value }) => [set, value]),
  );
  const before = loweredBefore(context, node);

  for (const [mine, theirs] of [
    [one, other],
    [other, one],
  ] as const) {
    const lowered = new Set([...before, ...writesOf(context, mine, false)].map(({ set }) => set));
    const rivals = writesOf(context, theirs, true).map(({ set }) => set);

    for (const { set, node: raise } of writesOf(context, mine, true)) {
      const raised = flags.get(set);
      const rival = rivals.find((each) => each !== set && flags.has(each) && !lowered.has(each));
      const left = rival === undefined ? undefined : flags.get(rival);

      if (raised !== undefined && left !== undefined) {
        context.report({ node: raise, messageId: "left", data: { raised, other: left } });
      }
    }
  }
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
    return {
      TryStatement(node) {
        if (node.handler !== null) compare(context, node, node.block, node.handler.body);
      },
      IfStatement(node) {
        if (node.alternate !== null) compare(context, node, node.consequent, node.alternate);
      },
    };
  },
});
