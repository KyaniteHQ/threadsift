import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree } from "@oxlint/plugins";

import { importedFrom, resolved } from "../shared/bindings.ts";
import {
  calledMethod,
  enclosing,
  FUNCTIONS,
  precedes,
  propertyOf,
  someWithin,
} from "../shared/tree.ts";

type Node = ESTree.Node;

const EVENTS: ReadonlySet<string> = new Set(["node:events"]);

const PASSED_ON: ReadonlySet<string> = new Set([
  "BinaryExpression",
  "ChainExpression",
  "LogicalExpression",
  "UnaryExpression",
]);

function textOf(context: Context, node: Node): string {
  return context.sourceCode.getText(node).replaceAll("?", "");
}

function isTested(node: Node): boolean {
  for (let child = node; child.parent !== null; child = child.parent) {
    const { parent } = child;

    if ("test" in parent) return parent.test === child;

    if (parent.type === "ReturnStatement") return true;

    if (!PASSED_ON.has(parent.type)) return false;
  }

  return false;
}

function isCheck(context: Context, node: Node, signal: string): boolean {
  if (node.type !== "MemberExpression" || textOf(context, node.object) !== signal) return false;

  return propertyOf(node) === "throwIfAborted"
    ? node.parent.type === "CallExpression"
    : propertyOf(node) === "aborted" && isTested(node);
}

function waitsBetween(scope: Node, one: Node, other: Node): boolean {
  const [first, second] = precedes(one, other) ? [one, other] : [other, one];

  return someWithin(
    scope,
    (inner) =>
      inner.type === "AwaitExpression" &&
      precedes(inner, second) &&
      inner.range[1] >= first.range[1],
  );
}

function checksSignal(context: Context, listener: Node, signal: string): boolean {
  for (
    let scope = enclosing(listener, FUNCTIONS);
    scope !== null;
    scope = enclosing(scope, FUNCTIONS)
  ) {
    const around = scope;

    if (
      someWithin(
        around,
        (inner) => isCheck(context, inner, signal) && !waitsBetween(around, inner, listener),
      )
    ) {
      return true;
    }
  }

  return false;
}

function isAbort(context: Context, event: Node | undefined): boolean {
  if (event === undefined) return false;

  const name = resolved(context, event);

  return name.type === "Literal" && name.value === "abort";
}

function listenedSignal(context: Context, call: ESTree.CallExpression): Node | null {
  const [first, second] = call.arguments;

  if (importedFrom(context, call.callee, EVENTS) === "once") {
    return first !== undefined && isAbort(context, second) ? first : null;
  }

  return calledMethod(call) === "addEventListener" &&
    call.callee.type === "MemberExpression" &&
    isAbort(context, first)
    ? call.callee.object
    : null;
}

export const abortCheckedRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Require a function that listens for abort to check first whether the signal has aborted already.",
    },
    messages: {
      late: "A signal that has aborted already sends no abort event, so this listener would never run and the wait would last for ever. Test {{signal}}.aborted in this function right before or after you add the listener, with no await between them.",
    },
  },
  createOnce(context) {
    const check = (node: Node, listened: Node) => {
      const signal = textOf(context, listened);

      if (!checksSignal(context, node, signal)) {
        context.report({ node, messageId: "late", data: { signal } });
      }
    };

    return {
      CallExpression(call) {
        const listened = listenedSignal(context, call);

        if (listened !== null) check(call, listened);
      },
      AssignmentExpression({ left }) {
        if (left.type === "MemberExpression" && propertyOf(left) === "onabort") {
          check(left, left.object);
        }
      },
    };
  },
});
