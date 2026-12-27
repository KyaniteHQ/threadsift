import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree } from "@oxlint/plugins";

import { bodyNodes, isBefore } from "../shared/node-walk.ts";
import type { FunctionNode, Node } from "../shared/node-walk.ts";
import { isInCatch, isUpdate, setterOf } from "../shared/state-setters.ts";
import { requestIn } from "../shared/web-requests.ts";

function isEmpty(node: Node | undefined | null): boolean {
  return node?.type === "Literal" && (node.value === null || node.value === false);
}

function startsEmpty(owner: ESTree.VariableDeclarator): boolean {
  return owner.init?.type === "CallExpression" && isEmpty(owner.init.arguments[0]);
}

function check(context: Context, owner: FunctionNode): void {
  const nodes = bodyNodes(owner);
  const write = nodes.find(
    (node) =>
      node.type === "AwaitExpression" && requestIn(context, node.argument, "write") !== null,
  );

  if (!owner.async || write === undefined) return;

  const cleared = new Set<Node>();
  const results = new Map<Node, Readonly<{ call: ESTree.CallExpression; failure: boolean }>>();

  for (const node of nodes) {
    if (node.type !== "CallExpression") continue;

    const setter = setterOf(context, node.callee);
    const [value] = node.arguments;

    if (setter?.kind !== "state") continue;

    if (isBefore(node, write)) {
      if (isEmpty(value)) cleared.add(setter.owner);
    } else if (!isEmpty(value) && !isUpdate(value) && startsEmpty(setter.owner)) {
      const failure = value?.type === "Literal" && value.value === true && isInCatch(node);

      results.set(setter.owner, { call: node, failure });
    }
  }

  for (const [state, { call, failure }] of results) {
    if (!cleared.has(state) && (cleared.size > 0 || failure)) {
      context.report({ node: call, messageId: "kept" });
    }
  }
}

export const clearedResultRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Require a new try of a write to clear every result of the last try: an old failure or an old answer otherwise stays beside the new one.",
    },
    messages: {
      kept: "This state shows the result of a write, and the next try does not clear it first, so the last failure or answer stays on the screen beside the new one. Set it to its empty value before the write, together with the other results.",
    },
    schema: [],
  },
  createOnce(context) {
    return {
      ArrowFunctionExpression(owner) {
        check(context, owner);
      },
      FunctionExpression(owner) {
        check(context, owner);
      },
      FunctionDeclaration(owner) {
        check(context, owner);
      },
    };
  },
});
