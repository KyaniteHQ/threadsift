import { defineRule } from "@oxlint/plugins";
import type { Context } from "@oxlint/plugins";

import { calledAs, definitionOf } from "../shared/bindings.ts";
import { browserName, valueOf } from "../shared/browser-names.ts";
import { contains, isFunction, memberName, nodesIn } from "../shared/node-walk.ts";
import type { FunctionNode, Node } from "../shared/node-walk.ts";
import { setterOf } from "../shared/state-setters.ts";
import { localFunction } from "../shared/web-requests.ts";

const SETTER = /^set[A-Z]/u;

const CALL_DEPTH = 2;

const MOVING = new Set([
  "document",
  "localStorage",
  "location",
  "matchMedia",
  "navigator",
  "sessionStorage",
]);

function isOutside(context: Context, updater: FunctionNode, node: Node): boolean {
  if (node.type !== "Identifier") return false;

  const definition = definitionOf(context, node);

  return definition !== null && !contains(updater, definition.node);
}

function readsCurrent(context: Context, updater: FunctionNode, node: Node): boolean {
  if (node.type === "MemberExpression") {
    return memberName(node) === "current" && isOutside(context, updater, node.object);
  }

  return (
    node.type === "VariableDeclarator" &&
    node.id.type === "ObjectPattern" &&
    node.init !== null &&
    isOutside(context, updater, node.init) &&
    node.id.properties.some(
      (property) =>
        property.type === "Property" &&
        property.key.type === "Identifier" &&
        property.key.name === "current",
    )
  );
}

function movingRead(context: Context, updater: FunctionNode, depth: number): Node | null {
  for (const node of nodesIn(updater)) {
    if (readsCurrent(context, updater, node)) return node;

    if (node.type === "Identifier" && MOVING.has(browserName(context, node) ?? "")) return node;

    const called = node.type === "CallExpression" ? localFunction(context, node.callee) : null;

    if (called !== null && depth > 0 && movingRead(context, called, depth - 1) !== null) {
      return node;
    }
  }

  return null;
}

export const pureUpdaterRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Refuse a ref or a value of the page that the function given to a state setter reads: it runs later, so it joins the state on screen with a control that has moved on since the answer.",
    },
    messages: {
      live: "This function runs when React applies the state, and it then reads what the screen asks for now, not what the state on screen was read for. Keep the value in the state and read it from there, or read it before the setter when the value of this moment is meant.",
    },
    schema: [],
  },
  createOnce(context) {
    return {
      CallExpression(call) {
        const [argument] = call.arguments;

        const setter = setterOf(context, call.callee);

        if (argument === undefined || setter === null) return;

        if (setter.kind !== "state" && !SETTER.test(calledAs(context, call))) return;

        const updater = valueOf(context, argument);

        if (!isFunction(updater) || updater.params.length === 0) return;

        const node = movingRead(context, updater, CALL_DEPTH);

        if (node !== null) context.report({ node, messageId: "live" });
      },
    };
  },
});
