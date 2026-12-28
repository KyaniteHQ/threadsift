import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree } from "@oxlint/plugins";

import { importedFrom, resolved } from "../shared/bindings.ts";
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

const EXITS: ReadonlySet<string> = new Set(["BreakStatement", "ReturnStatement", "ThrowStatement"]);

const EVENT_MODULES: ReadonlySet<string> = new Set(["node:events"]);

const ONCE: ReadonlySet<string | null> = new Set(["once", "prependOnceListener"]);

function isReader(context: Context, node: Node): boolean {
  if (calledMethod(resolved(context, node)) === "getReader") return true;

  const name = node.type === "Identifier" ? node.name : propertyOf(node);

  return name !== null && /reader$/iu.test(name);
}

function isIterator(context: Context, { parent }: Node, node: Node): boolean {
  if (parent?.type === "AwaitExpression") return true;

  const made = resolved(context, node);

  return (
    made.type === "CallExpression" &&
    made.callee.type === "MemberExpression" &&
    made.callee.computed &&
    propertyOf(made.callee.property) === "asyncIterator"
  );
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

function nameOf(step: Node): string | null {
  if ("id" in step && step.id?.type === "Identifier") return step.id.name;

  const { parent } = step;

  if (parent?.type === "VariableDeclarator") {
    return parent.id.type === "Identifier" ? parent.id.name : null;
  }

  return parent === null ? null : keyOf(parent);
}

function isRepeated(call: Node): boolean {
  const step = enclosing(call, STEPS);

  if (step === null) return false;

  if (LOOPS.has(step.type)) return true;

  const name = nameOf(step);

  return (
    name === "pull" ||
    (name !== null &&
      someWithin(
        step,
        (inner) =>
          inner.type === "CallExpression" &&
          (inner.callee.type === "Identifier" ? inner.callee.name : propertyOf(inner.callee)) ===
            name,
      ))
  );
}

function alwaysEnds(statement: Node | null | undefined): boolean {
  if (statement?.type === "BlockStatement") return statement.body.some((each) => alwaysEnds(each));

  if (statement?.type === "IfStatement") {
    return alwaysEnds(statement.consequent) && alwaysEnds(statement.alternate);
  }

  return statement !== null && statement !== undefined && EXITS.has(statement.type);
}

function takesFirstData(context: Context, call: ESTree.CallExpression): boolean {
  const event =
    importedFrom(context, call.callee, EVENT_MODULES) === "once"
      ? call.arguments[1]
      : ONCE.has(calledMethod(call))
        ? call.arguments[0]
        : undefined;

  return event?.type === "Literal" && event.value === "data";
}

export const wholeStreamRule = defineRule({
  meta: {
    type: "problem",
    docs: { description: "Require a read of a stream to go on until the stream is done." },
    messages: {
      chunk:
        "This takes only the first chunk, and where the network cuts it is luck. Read until done, or through readCapped or readPrefix (src/core/kernel/capped.ts).",
    },
  },
  createOnce(context) {
    return {
      ForOfStatement(loop) {
        if (loop.await && alwaysEnds(loop.body)) {
          context.report({ node: loop, messageId: "chunk" });
        }
      },
      CallExpression(call) {
        const { callee } = call;

        if (takesFirstData(context, call)) context.report({ node: call, messageId: "chunk" });

        if (callee.type !== "MemberExpression") return;

        if (call.arguments.length > 0) return;

        const result = boundTo(call);
        const isRead =
          calledMethod(call) === "read" &&
          (takes(result, "value") || isReader(context, callee.object));
        const isNext = calledMethod(call) === "next" && isIterator(context, call, callee.object);
        const neverEnds = takes(result, "value") && !takes(result, "done");

        if ((isRead || isNext) && (neverEnds || !isRepeated(call))) {
          context.report({ node: call, messageId: "chunk" });
        }
      },
    };
  },
});
