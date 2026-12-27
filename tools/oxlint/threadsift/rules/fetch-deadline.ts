import { defineRule } from "@oxlint/plugins";
import type { Context } from "@oxlint/plugins";

import { definitionOf } from "../shared/bindings.ts";
import { browserName, valueOf } from "../shared/browser-names.ts";
import { memberName, nodesIn } from "../shared/node-walk.ts";
import type { Node } from "../shared/node-walk.ts";

function hasTimeout(context: Context, node: Node, seen: Set<Node>): boolean {
  return [...nodesIn(node)].some((each) => {
    if (each.type === "MemberExpression") {
      return (
        each.object.type === "Identifier" &&
        each.object.name === "AbortSignal" &&
        memberName(each) === "timeout"
      );
    }

    if (each.type !== "Identifier") return false;

    const definition = definitionOf(context, each);

    if (definition === null || definition.type === "Parameter") return false;

    const source = definition.node;

    if (seen.has(source)) return false;

    seen.add(source);

    if (source.type === "VariableDeclarator") {
      return source.init !== null && hasTimeout(context, source.init, seen);
    }

    return source.type === "FunctionDeclaration" && hasTimeout(context, source, seen);
  });
}

function signalsOf(context: Context, init: Node): Array<Node> {
  const options = valueOf(context, init);

  if (options.type !== "ObjectExpression") return [options];

  const own = options.properties.flatMap((property) =>
    property.type === "Property" &&
    property.key.type === "Identifier" &&
    property.key.name === "signal"
      ? [property.value]
      : [],
  );

  return own.length > 0
    ? own
    : options.properties.flatMap((property) =>
        property.type === "SpreadElement" ? signalsOf(context, property.argument) : [],
      );
}

export const fetchDeadlineRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Require a time limit on every fetch of the web app and the Extension: a request that never answers leaves the screen waiting for good.",
    },
    messages: {
      unbounded:
        "This request has no time limit of its own, so a server that never answers leaves the screen waiting for good. Give fetch a signal that is built from AbortSignal.timeout, joined with the caller's signal through within (src/core/contract/deadline.ts).",
    },
    schema: [],
  },
  createOnce(context) {
    return {
      CallExpression(call) {
        if (browserName(context, call.callee) !== "fetch") return;

        const [, init] = call.arguments;
        const signals = init === undefined ? [] : signalsOf(context, init);

        if (!signals.some((signal) => hasTimeout(context, signal, new Set()))) {
          context.report({ node: call, messageId: "unbounded" });
        }
      },
    };
  },
});
