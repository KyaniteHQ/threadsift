import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree } from "@oxlint/plugins";

import { browserName } from "../shared/browser-names.ts";
import { nodesIn } from "../shared/node-walk.ts";
import type { Node } from "../shared/node-walk.ts";

const OUTSIDE = new Set([
  "history",
  "localStorage",
  "location",
  "matchMedia",
  "navigator",
  "sessionStorage",
]);

function readsOutside(context: Context, node: Node): boolean {
  return [...nodesIn(node)].some((each) => OUTSIDE.has(browserName(context, each) ?? ""));
}

function isFrozen({ id, init }: ESTree.VariableDeclarator): boolean {
  if (init?.type !== "CallExpression" || init.callee.type !== "Identifier") return false;

  const [, second] = init.arguments;

  if (init.callee.name === "useState") {
    return id.type === "ArrayPattern" && id.elements.length === 1;
  }

  return (
    init.callee.name === "useMemo" &&
    second?.type === "ArrayExpression" &&
    second.elements.length === 0
  );
}

export const frozenOutsideValueRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Refuse a state without a setter whose value comes from the address or the browser storage: it keeps the value of the first render for good.",
    },
    messages: {
      frozen:
        "This keeps what the address or the storage said at the first render, and nothing can change it, so an old result stays on the screen. Keep the setter and clear the value when it no longer applies, or read the address through useRoute.",
    },
    schema: [],
  },
  createOnce(context) {
    return {
      VariableDeclarator(state) {
        if (state.init !== null && isFrozen(state) && readsOutside(context, state.init)) {
          context.report({ node: state.init, messageId: "frozen" });
        }
      },
    };
  },
});
