import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree } from "@oxlint/plugins";

import { nodeReaches } from "../shared/called-source.ts";
import {
  calledName,
  functionAround,
  importedName,
  methodOf,
  nameOf,
  namedBy,
  throughWrappers,
  variableOf,
} from "../shared/test-syntax.ts";

type Node = ESTree.Node;

const GENERATES = /^(?:generate|stream)(?:Text|Object)$/u;

const MODEL_CALLS = /^(?:doGenerate|doStream)$/u;

const REASON = /\bfinishReason\b/u;

function generates(context: Context, node: ESTree.CallExpression): boolean {
  if (MODEL_CALLS.test(methodOf(node) ?? "")) return true;

  return GENERATES.test(importedName(context, node.callee) ?? calledName(node) ?? "");
}

const REASON_READ =
  /\.(?:finish_reason|finishReason|stop_reason)\b|\{[^{}]*\b(?:finish_reason|finishReason|stop_reason)\b[^{}]*\}\s*=(?!>)/u;

const PART = new Set(["message", "delta", "text"]);

function runsPrompt(node: ESTree.CallExpression): boolean {
  const [, input] = node.arguments;

  return (
    methodOf(node) === "run" &&
    input?.type === "ObjectExpression" &&
    input.properties.some(
      (property) =>
        property.type === "Property" && /^(?:messages|prompt)$/u.test(nameOf(property.key) ?? ""),
    )
  );
}

function isFirstChoice(node: ESTree.MemberExpression): boolean {
  const { object, parent, property } = node;

  return (
    node.computed &&
    nameOf(object) === "choices" &&
    property.type === "Literal" &&
    property.value === 0 &&
    parent.type === "MemberExpression" &&
    PART.has(nameOf(parent) ?? "")
  );
}

type Fate = "read" | "handed" | "unread";

const CHOICES = new Set(["ConditionalExpression", "LogicalExpression"]);

const SETTLING = new Set(["catch", "finally"]);

function judged(isRead: boolean): Fate {
  return isRead ? "read" : "unread";
}

function isReturned(node: Node): boolean {
  const { parent } = node;

  return (
    parent?.type === "ReturnStatement" ||
    (parent?.type === "ArrowFunctionExpression" && parent.body === node)
  );
}

function isStream(name: string | null): boolean {
  return name === "stream" || name === "fullStream";
}

function fateOfStream(context: Context, use: Node): Fate {
  const { parent } = use;

  if (parent?.type === "ForOfStatement" && parent.right === use) {
    return judged(nodeReaches(context, parent, REASON));
  }

  if (parent?.type === "MemberExpression" && parent.object === use) {
    return judged(nodeReaches(context, functionAround(use) ?? context.sourceCode.ast, REASON));
  }

  if (parent?.type === "CallExpression" && parent.callee !== use) {
    return judged(nodeReaches(context, parent, REASON));
  }

  const isPassedOn = parent?.type === "Property" && isReturned(parent.parent);

  return isPassedOn || isReturned(use) ? "handed" : "unread";
}

function fateOfUse(context: Context, use: Node): Fate {
  const { parent } = use;

  if (parent?.type === "MemberExpression" && parent.object === use) {
    const name = nameOf(parent);

    return isStream(name) ? fateOfStream(context, parent) : judged(name === "finishReason");
  }

  if (parent?.type === "VariableDeclarator" && parent.id.type === "ObjectPattern") {
    return judged(REASON.test(context.sourceCode.getText(parent.id)));
  }

  if (parent?.type === "CallExpression" && parent.callee !== use) {
    return judged(nodeReaches(context, parent, REASON));
  }

  return isReturned(use) ? "handed" : "unread";
}

function fateOfValue(
  context: Context,
  held: Node,
  call: Node,
  judge: (context: Context, use: Node) => Fate = fateOfUse,
): Fate {
  const references = variableOf(context, held)?.references ?? [];
  const rewritten = references
    .filter((each) => each.isWrite() && each.identifier.range[0] > call.range[1])
    .map((each) => each.identifier.range[0]);
  const end = Math.min(...rewritten, Number.POSITIVE_INFINITY);

  const fates = new Set(
    references
      .filter(
        (each) =>
          each.isRead() &&
          each.identifier.range[0] >= call.range[1] &&
          each.identifier.range[0] < end,
      )
      .map((each) => judge(context, each.identifier)),
  );

  if (fates.has("read")) return "read";

  return fates.has("handed") ? "handed" : "unread";
}

function fateOfPattern(context: Context, pattern: Node, call: Node): Fate {
  if (REASON.test(context.sourceCode.getText(pattern))) return "read";

  if (pattern.type !== "ObjectPattern") return "unread";

  const [stream] = pattern.properties.flatMap((property) =>
    property.type === "Property" && isStream(nameOf(property.key)) ? [property.value] : [],
  );

  return stream === undefined ? "unread" : fateOfValue(context, stream, call, fateOfStream);
}

function fateOf(context: Context, call: Node, around: Node): Fate {
  const whole = throughWrappers(call);
  const { parent } = whole;

  if (parent === null) return "unread";

  if (CHOICES.has(parent.type)) return fateOf(context, parent, around);

  if (isReturned(whole)) return "handed";

  if (parent.type === "VariableDeclarator" || parent.type === "AssignmentExpression") {
    const target = parent.type === "VariableDeclarator" ? parent.id : parent.left;

    if (target.type === "Identifier") return fateOfValue(context, target, call);

    return target.type === "ObjectPattern"
      ? fateOfPattern(context, target, call)
      : judged(nodeReaches(context, around, REASON));
  }

  if (parent.type === "MemberExpression" && parent.object === whole) {
    const name = nameOf(parent) ?? "";
    const chained = parent.parent;

    if (name === "finishReason") return "read";

    if (isStream(name)) return fateOfStream(context, parent);

    if (chained.type !== "CallExpression" || (name !== "then" && !SETTLING.has(name))) {
      return "unread";
    }

    return name === "then" && nodeReaches(context, chained, REASON)
      ? "read"
      : SETTLING.has(name)
        ? fateOf(context, chained, around)
        : fateOfUse(context, chained);
  }

  if (parent.type === "CallExpression") {
    return nodeReaches(context, parent, REASON) ? "read" : fateOf(context, parent, around);
  }

  return judged(nodeReaches(context, around, REASON));
}

export const finishReasonRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Refuse code that takes the answer of a model without reading why the model stopped.",
    },
    messages: {
      unread:
        "A model that stopped at its length limit or at a content filter still answers, with part of an answer or none. Read finishReason before the answer is used.",
    },
  },
  createOnce(context) {
    const calls: Array<ESTree.CallExpression> = [];
    const answers: Array<Node> = [];

    return {
      before() {
        calls.length = 0;
        answers.length = 0;
      },
      CallExpression(node) {
        calls.push(node);

        if (runsPrompt(node)) answers.push(node);
      },
      MemberExpression(node) {
        if (isFirstChoice(node)) answers.push(node);
      },
      "Program:exit"(program) {
        for (const answer of answers) {
          if (!nodeReaches(context, functionAround(answer) ?? program, REASON_READ)) {
            context.report({ node: answer, messageId: "unread" });
          }
        }

        const wrappers = new Set<Node>();
        const found = calls.filter((call) => generates(context, call));
        const seen = new Set<ESTree.CallExpression>(found);

        for (let next = found.pop(); next !== undefined; next = found.pop()) {
          const around = functionAround(next);
          const fate = fateOf(context, next, around ?? program);

          if (fate === "read") continue;

          const name = around === null ? null : namedBy(around);

          if (fate === "unread") {
            context.report({ node: next, messageId: "unread" });
          } else if (name !== null && !wrappers.has(name)) {
            wrappers.add(name);

            for (const call of calls) {
              const isWrapped =
                nameOf(call.callee) !== null &&
                variableOf(context, call.callee) !== null &&
                variableOf(context, call.callee) === variableOf(context, name);

              if (isWrapped && !seen.has(call)) {
                seen.add(call);
                found.push(call);
              }
            }
          }
        }
      },
    };
  },
});
