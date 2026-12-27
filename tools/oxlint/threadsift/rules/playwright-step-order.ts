import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree } from "@oxlint/plugins";

import {
  ancestorsOf,
  isFunction,
  methodOf,
  receiverOf,
  siblingsOf,
  statementOf,
} from "../shared/test-syntax.ts";

type Node = ESTree.Node;

const RETRIED = /\bawait\s+expect(?:\.\w+)?\((?!\s*await\b)/u;

const SIGNALS = /\bwaitFor\w*\(|\.promise\b/u;

const ABSENT = /\.not\.|\.(?:toBeHidden|toBeEmpty)\(|\.toHaveCount\(0\)/u;

const SHOWN = /^[^;]*?\)\.(?:toBeVisible\(|toHaveCount\([1-9])/u;

const UNSETTLED = /\.(?:goto|reload|goBack|goForward)\(|\bclock\s*\.\w+\(/u;

const WRITES = new Set(["post", "put", "patch"]);

const REQUEST = /(?:^|\.)request$/u;

function neighbour(node: Node, step: -1 | 1): Node | null {
  const { list, at } = siblingsOf(statementOf(node));

  return at === -1 ? null : (list[at + step] ?? null);
}

function isStep(node: Node): boolean {
  const statement = statementOf(node);

  if (statement.type !== "ExpressionStatement") return false;

  const { expression } = statement;

  return (
    expression === node || (expression.type === "AwaitExpression" && expression.argument === node)
  );
}

function restoresViewport(context: Context, node: Node): boolean {
  return ancestorsOf(node).some((each) => {
    if (!isFunction(each)) return false;

    const text = context.sourceCode.getText(each);

    return /finally\s*\{[^}]*setViewportSize/u.test(text) || /\.newPage\(/u.test(text);
  });
}

function waits(context: Context, step: Node): boolean {
  const text = context.sourceCode.getText(step);

  return SIGNALS.test(text) || RETRIED.test(text);
}

function wasShown(context: Context, node: Node, step: Node): boolean {
  const { list, at } = siblingsOf(statementOf(node));
  const subject = /\bexpect(\([^;]*?\))\.(?:not|to\w+)\b/u.exec(
    context.sourceCode.getText(step),
  )?.[1];

  return (
    subject !== undefined &&
    list.slice(0, at).some((each) => {
      const [, ...claims] = context.sourceCode.getText(each).split(`expect${subject.slice(0, -1)}`);

      return claims.some((claim) => SHOWN.test(claim));
    })
  );
}

function seesAnswer(context: Context, node: Node, step: Node): boolean {
  const text = context.sourceCode.getText(step);

  if (SIGNALS.test(text)) return true;

  return RETRIED.test(text) && (!ABSENT.test(text) || wasShown(context, node, step));
}

type Message = "escape" | "pause" | "released" | "body" | "viewport";

type Check = (context: Context, node: ESTree.CallExpression, receiver: Node) => boolean;

const CHECKS: Readonly<Record<Message, readonly [ReadonlySet<string>, Check]>> = {
  escape: [
    new Set(["press"]),
    (context, node) => {
      const [key] = node.arguments;
      const next = neighbour(node, 1);

      return (
        key?.type === "Literal" &&
        key.value === "Escape" &&
        isStep(node) &&
        next !== null &&
        !waits(context, next)
      );
    },
  ],
  pause: [
    new Set(["pauseAt"]),
    (context, node) => {
      const before = neighbour(node, -1);

      return (
        before !== null &&
        UNSETTLED.test(context.sourceCode.getText(before)) &&
        !waits(context, before)
      );
    },
  ],
  released: [
    new Set(["resolve"]),
    (context, node, receiver) => {
      const next = neighbour(node, 1);

      return (
        receiver.type === "Identifier" &&
        isStep(node) &&
        !ancestorsOf(node).some((each) => methodOf(each) === "route") &&
        next !== null &&
        /^await\b|\bexpect\(/u.test(context.sourceCode.getText(next)) &&
        !seesAnswer(context, node, next)
      );
    },
  ],
  body: [
    WRITES,
    (context, node, receiver) =>
      node.arguments.length === 1 && REQUEST.test(context.sourceCode.getText(receiver)),
  ],
  viewport: [new Set(["setViewportSize"]), (context, node) => !restoresViewport(context, node)],
};

export const playwrightStepOrderRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Refuse a browser test step that does not wait for the effect of the step before it, or that leaves the page changed for the next one.",
    },
    messages: {
      escape:
        "Escape closes something, and the next step starts before it has closed. Expect the closed state or the returned focus first.",
      pause:
        "The clock is paused before the page has started its timers. Expect something that the page shows first.",
      released:
        "This lets a held answer go, and the next step does not wait until it has arrived, so a check that nothing changed can pass too early. Await a promise that resolves after the answer was delivered.",
      body: "A write without a body carries no content type, so the server refuses it as a possible cross-site form. Pass data, {} when there is nothing to send.",
      viewport:
        "Later steps inherit this size. Change it in a function that sets the size of before in a finally block.",
    },
  },
  createOnce(context) {
    return {
      CallExpression(node) {
        const name = methodOf(node);
        const receiver = receiverOf(node);

        if (name === null || receiver === null) return;

        for (const [messageId, [methods, isWrong]] of Object.entries(CHECKS)) {
          if (methods.has(name) && isWrong(context, node, receiver)) {
            context.report({ node, messageId });
          }
        }
      },
    };
  },
});
