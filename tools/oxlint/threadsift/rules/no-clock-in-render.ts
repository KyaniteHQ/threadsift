import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree, Variable } from "@oxlint/plugins";

import type { Node } from "../shared/react-code.ts";
import { calleeName, functionAround, nameOfFunction, variableOf } from "../shared/react-code.ts";

const CLOCKS = new Set(["Date.now", "Math.random", "performance.now"]);

type FunctionNode = NonNullable<ReturnType<typeof functionAround>>;

function readsClock(node: ESTree.CallExpression): boolean {
  const { callee } = node;

  return (
    callee.type === "MemberExpression" &&
    callee.object.type === "Identifier" &&
    CLOCKS.has(callee.object.name + "." + (calleeName(node) ?? ""))
  );
}

function variableFor(context: Context, node: FunctionNode): Variable | null {
  if (node.type !== "ArrowFunctionExpression" && node.id !== null) {
    return variableOf(context, node.id);
  }

  return node.parent?.type === "VariableDeclarator" ? variableOf(context, node.parent.id) : null;
}

function runsInComponent(context: Context, start: Node): boolean {
  const seen = new Set<Node>();
  const pending = [functionAround(start)];

  for (let at = pending.pop(); at !== undefined; at = pending.pop()) {
    if (at === null || seen.has(at)) continue;

    seen.add(at);

    const name = nameOfFunction(at);

    if (name === null || /^use[A-Z]/u.test(name)) continue;

    if (/^[A-Z]/u.test(name)) return true;

    for (const { identifier } of variableFor(context, at)?.references ?? []) {
      if (identifier.parent?.type === "CallExpression" && identifier.parent.callee === identifier) {
        pending.push(functionAround(identifier));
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
        "A component calls this function while it renders, so its text depends on when each row happened to render. Take the time as a parameter from the screen that holds it.",
    },
  },
  createOnce(context) {
    return {
      CallExpression(node) {
        if (readsClock(node) && runsInComponent(context, node)) {
          context.report({ node, messageId: "impure" });
        }
      },
      NewExpression(node) {
        if (
          node.callee.type === "Identifier" &&
          node.callee.name === "Date" &&
          node.arguments.length === 0 &&
          runsInComponent(context, node)
        ) {
          context.report({ node, messageId: "impure" });
        }
      },
    };
  },
});
