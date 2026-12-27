import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree } from "@oxlint/plugins";

import { isFunction } from "../shared/jsx.ts";
import type { FunctionNode } from "../shared/jsx.ts";
import { functionNamed, memberName, valueOf } from "../shared/values.ts";

const LOOKS = /\bactiveElement\b|\bunmoved\(|:focus\b/u;

function functionOf(node: ESTree.Node): FunctionNode | null {
  let at = node.parent;

  while (at !== null && !isFunction(at)) at = at.parent;

  return at;
}

function isDeferred({ parent }: FunctionNode): boolean {
  return (
    parent?.type === "CallExpression" &&
    parent.callee.type === "Identifier" &&
    /^(?:flushSync|queueMicrotask|requestAnimationFrame|setTimeout|startTransition)$/u.test(
      parent.callee.name,
    )
  );
}

function runsLate(handler: FunctionNode): boolean {
  const { parent } = handler;

  return (
    parent?.type === "CallExpression" &&
    parent.callee.type === "MemberExpression" &&
    /^(?:then|catch|finally)$/u.test(memberName(parent.callee) ?? "")
  );
}

function looks(context: Context, test: ESTree.Node): boolean {
  if (test.type === "LogicalExpression") {
    return looks(context, test.left) || looks(context, test.right);
  }

  if (test.type === "UnaryExpression") return looks(context, test.argument);

  return LOOKS.test(context.sourceCode.getText(valueOf(context, test)));
}

function leaves(statement: ESTree.Node): boolean {
  if (statement.type === "BlockStatement") return statement.body.some((each) => leaves(each));

  return statement.type === "ReturnStatement" || statement.type === "ThrowStatement";
}

function isGuarded(context: Context, focus: ESTree.Node, owner: FunctionNode): boolean {
  let child = focus;
  let at = focus.parent;

  while (at !== null && at !== owner) {
    if (
      (at.type === "IfStatement" || at.type === "ConditionalExpression") &&
      at.test !== child &&
      looks(context, at.test)
    ) {
      return true;
    }

    if (at.type === "LogicalExpression" && at.right === child && looks(context, at.left)) {
      return true;
    }

    if (
      at.type === "BlockStatement" &&
      at.body.some(
        (statement) =>
          statement.type === "IfStatement" &&
          statement.range[1] <= focus.range[0] &&
          leaves(statement.consequent) &&
          looks(context, statement.test),
      )
    ) {
      return true;
    }

    child = at;
    at = at.parent;
  }

  return false;
}

export const focusAfterAwaitRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description: "Focus moves after a wait only when the owner has not moved it meanwhile.",
    },
    messages: {
      stolen:
        "The owner may have moved on while this waited, and focus() takes the keyboard back. Start watchFocus() of web/src/base/focus-watch.ts before the wait and move focus only when unmoved() is true.",
    },
  },
  createOnce(context) {
    let waits = new Map<FunctionNode, number>();

    const isLate = (node: ESTree.Node, owner: FunctionNode): boolean => {
      const waited = waits.get(owner);

      if ((waited !== undefined && waited <= node.range[0]) || runsLate(owner)) {
        return !isGuarded(context, node, owner);
      }

      const outer = isDeferred(owner) ? functionOf(owner) : null;

      return outer !== null && !isGuarded(context, node, owner) && isLate(owner, outer);
    };

    const movesFocus = (node: ESTree.CallExpression): boolean => {
      const { callee } = node;

      if (callee.type === "MemberExpression") {
        return (
          memberName(callee) === "focus" &&
          !(callee.object.type === "Identifier" && callee.object.name === "window")
        );
      }

      const called = functionNamed(context, callee);
      const text = called === null ? "" : context.sourceCode.getText(called.body ?? called);

      return (
        /\.focus\(/u.test(text) && !/=>|\bfunction\b|\bawait\b/u.test(text) && !LOOKS.test(text)
      );
    };

    return {
      before() {
        waits = new Map();
      },
      AwaitExpression(node) {
        const owner = functionOf(node);

        if (owner !== null && !waits.has(owner)) waits.set(owner, node.range[1]);
      },
      "CallExpression:exit"(node) {
        const owner = functionOf(node);

        if (owner !== null && movesFocus(node) && isLate(node, owner)) {
          context.report({ node, messageId: "stolen" });
        }
      },
    };
  },
});
