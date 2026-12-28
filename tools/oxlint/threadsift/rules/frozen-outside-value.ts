import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree } from "@oxlint/plugins";

import { calledAs } from "../shared/bindings.ts";
import { browserName } from "../shared/browser-names.ts";
import { contains, nodesIn } from "../shared/node-walk.ts";
import type { Node } from "../shared/node-walk.ts";
import { localFunction } from "../shared/web-requests.ts";

const OUTSIDE = new Set([
  "history",
  "localStorage",
  "location",
  "matchMedia",
  "navigator",
  "sessionStorage",
]);

const CALL_DEPTH = 2;

function readsOutside(context: Context, node: Node, depth = CALL_DEPTH): boolean {
  return [...nodesIn(node)].some((each) => {
    if (OUTSIDE.has(browserName(context, each) ?? "")) return true;

    if (each.type !== "Identifier" || depth === 0) return false;

    const named = localFunction(context, each);

    return named !== null && !contains(named, each) && readsOutside(context, named, depth - 1);
  });
}

function isFrozen(context: Context, { id, init }: ESTree.VariableDeclarator): boolean {
  if (init?.type !== "CallExpression") return false;

  const [, second] = init.arguments;
  const hook = calledAs(context, init);

  if (hook === "useState") {
    return id.type === "ArrayPattern" && id.elements.length === 1;
  }

  return hook === "useMemo" && second?.type === "ArrayExpression" && second.elements.length === 0;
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
        if (state.init !== null && isFrozen(context, state) && readsOutside(context, state.init)) {
          context.report({ node: state.init, messageId: "frozen" });
        }
      },
    };
  },
});
