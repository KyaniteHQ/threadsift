import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree } from "@oxlint/plugins";

import { initOf } from "../shared/tool-calls.ts";
import { calledMethod, enclosing, FUNCTIONS, propertyOf, someWithin } from "../shared/tree.ts";

type Node = ESTree.Node;

const CUTTERS: ReadonlySet<string | null> = new Set(["slice", "substring"]);
const ANSWER_FIELDS: ReadonlySet<string | null> = new Set(["body", "text"]);
const HANDLERS: ReadonlySet<string | null> = new Set(["catch", "then"]);

function isMethodOf(node: Node, object: string, method: string): boolean {
  return (
    node.type === "CallExpression" &&
    calledMethod(node) === method &&
    node.callee.type === "MemberExpression" &&
    node.callee.object.type === "Identifier" &&
    node.callee.object.name === object
  );
}

function readsAnswer(node: Node, reader: string): boolean {
  return (
    node.type === "CallExpression" && calledMethod(node) === reader && node.arguments.length === 0
  );
}

function cutsAnswer(node: Node): boolean {
  return (
    node.type === "CallExpression" &&
    CUTTERS.has(calledMethod(node)) &&
    node.callee.type === "MemberExpression" &&
    ANSWER_FIELDS.has(propertyOf(node.callee.object))
  );
}

function wholeAnswer(context: Context, node: Node): boolean {
  if (node.type !== "CallExpression" || !isMethodOf(node, "JSON", "stringify")) return false;

  const [value] = node.arguments;

  return value?.type === "Identifier" && initOf(context, value)?.type === "AwaitExpression";
}

function quotesAnswer(context: Context, part: Node): boolean {
  return someWithin(
    part,
    (inner) => cutsAnswer(inner) || readsAnswer(inner, "text") || wholeAnswer(context, inner),
  );
}

function caught(node: Node): boolean {
  const { parent } = node;

  if (parent !== null && HANDLERS.has(propertyOf(parent))) return true;

  for (let inner = node; inner.parent !== null; inner = inner.parent) {
    const outer = inner.parent;

    if (FUNCTIONS.has(outer.type)) return false;
    const guarded = outer.type === "TryStatement" && outer.handler !== null;

    if (guarded && outer.block === inner) return true;
  }

  return false;
}

export const toolAnswerTextRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Keep the text of an answer from outside out of the messages of a tool: the logs of this repository are public.",
    },
    messages: {
      quoted:
        "This puts the text of an answer into a message, and CI logs are public. Name the status and the known fields only, as describeAnswer (tools/extension-store-error.ts) does.",
      decoded:
        "When the body is not JSON, the SyntaxError quotes it, and CI logs are public. Read it with answerJson or parsedJson (tools/answer-json.ts), which name only the source.",
    },
  },
  createOnce(context) {
    return {
      TemplateLiteral(template) {
        if (enclosing(template, new Set(["TemplateLiteral"])) !== null) return;

        for (const part of template.expressions) {
          if (quotesAnswer(context, part)) context.report({ node: part, messageId: "quoted" });
        }
      },
      CallExpression(call) {
        const [value] = call.arguments;
        const parsesAnswer =
          isMethodOf(call, "JSON", "parse") && value !== undefined && propertyOf(value) === "text";

        const decodes = call.parent.type === "AwaitExpression" && readsAnswer(call, "json");

        if ((decodes || parsesAnswer) && !caught(call)) {
          context.report({ node: call, messageId: "decoded" });
        }
      },
    };
  },
});
