import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree } from "@oxlint/plugins";

import { resolved } from "../shared/bindings.ts";
import {
  calledMethod,
  enclosing,
  FUNCTIONS,
  keyOf,
  LOOPS,
  propertyOf,
  someWithin,
} from "../shared/tree.ts";

type Node = ESTree.Node;

const STEPS: ReadonlySet<string> = new Set([...LOOPS, ...FUNCTIONS]);

const REPEATS: ReadonlySet<string | null> = new Set(["enqueue"]);

function isReader(context: Context, node: Node): boolean {
  if (calledMethod(resolved(context, node)) === "getReader") return true;

  const name = node.type === "Identifier" ? node.name : propertyOf(node);

  return name !== null && /reader$/iu.test(name);
}

function takes(pattern: Node | undefined, name: string): boolean {
  return (
    pattern?.type === "ObjectPattern" &&
    pattern.properties.some((property) => keyOf(property) === name)
  );
}

function boundTo(read: Node): Node | undefined {
  const { parent } = read;

  if (parent?.type === "AwaitExpression") return boundTo(parent);

  if (parent?.type === "VariableDeclarator") return parent.id;

  const then = parent?.parent;
  const [callback] = then?.type === "CallExpression" ? then.arguments : [];

  return callback !== undefined && "params" in callback ? callback.params[0] : undefined;
}

function isRepeated(call: Node): boolean {
  const step = enclosing(call, STEPS);

  return (
    step === null ||
    LOOPS.has(step.type) ||
    someWithin(step, (inner) => REPEATS.has(calledMethod(inner)))
  );
}

export const wholeStreamRule = defineRule({
  meta: {
    type: "problem",
    docs: { description: "Require a read of a stream to go on until the stream is done." },
    messages: {
      chunk:
        "One read returns only the first chunk, and where the network cuts it is luck. Read until done, or through readCapped or readPrefix (src/core/kernel/capped.ts).",
    },
  },
  createOnce(context) {
    return {
      CallExpression(call) {
        const { callee } = call;

        if (calledMethod(call) !== "read" || callee.type !== "MemberExpression") return;

        if (call.arguments.length > 0) return;

        const result = boundTo(call);
        const isStream = takes(result, "value") || isReader(context, callee.object);
        const neverEnds = takes(result, "value") && !takes(result, "done");

        if (isStream && (neverEnds || !isRepeated(call))) {
          context.report({ node: call, messageId: "chunk" });
        }
      },
    };
  },
});
