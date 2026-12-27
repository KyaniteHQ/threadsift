import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree, Variable } from "@oxlint/plugins";

import type { FunctionNode, Node } from "../shared/react-code.ts";
import {
  calleeName,
  functionAround,
  globalPathOf,
  nameOfFunction,
  variableOf,
} from "../shared/react-code.ts";

const CLOCKS = new Set(["Date.now", "Math.random", "performance.now"]);
const AT_ONCE = new Set([
  "every",
  "filter",
  "find",
  "findIndex",
  "flatMap",
  "forEach",
  "from",
  "map",
  "reduce",
  "some",
  "sort",
  "toSorted",
  "useMemo",
]);

function variableFor(context: Context, node: FunctionNode): Variable | null {
  if (node.type !== "ArrowFunctionExpression" && node.id !== null) {
    return variableOf(context, node.id);
  }

  const direct = node.parent;
  const declared = direct?.type === "CallExpression" ? direct.parent : direct;

  return declared?.type === "VariableDeclarator" ? variableOf(context, declared.id) : null;
}

function runsAtOnce(node: Node): boolean {
  const { parent } = node;

  return (
    parent?.type === "CallExpression" &&
    (parent.callee === node || AT_ONCE.has(calleeName(parent) ?? ""))
  );
}

function runsInComponent(context: Context, start: Node): boolean {
  const seen = new Set<Node>();
  const pending = [functionAround(start)];

  for (let at = pending.pop(); at !== undefined; at = pending.pop()) {
    if (at === null || seen.has(at)) continue;

    seen.add(at);

    const name = nameOfFunction(at);

    if (runsAtOnce(at)) {
      pending.push(functionAround(at));
    } else if (name !== null && /^[A-Z]/u.test(name)) {
      return true;
    } else if (name !== null && !/^use[A-Z]/u.test(name)) {
      for (const { identifier } of variableFor(context, at)?.references ?? []) {
        if (runsAtOnce(identifier)) pending.push(functionAround(identifier));
      }
    }
  }

  return false;
}

export const noClockInRenderRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description: "Refuse a helper that reads the clock or chance while a component renders.",
    },
    messages: {
      impure:
        "A component calls this while it renders, so its text depends on when each row happened to render. Take the time as a parameter from the screen that holds it.",
    },
  },
  createOnce(context) {
    const check = (node: ESTree.CallExpression | ESTree.NewExpression): void => {
      const path = globalPathOf(context, node.callee);
      const reads =
        node.type === "CallExpression"
          ? CLOCKS.has(path)
          : path === "Date" && node.arguments.length === 0;

      if (reads && runsInComponent(context, node)) context.report({ node, messageId: "impure" });
    };

    return { CallExpression: check, NewExpression: check };
  },
});
