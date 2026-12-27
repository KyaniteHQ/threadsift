import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree } from "@oxlint/plugins";

import { initOf, receiverOf, sourceOf } from "../shared/tool-calls.ts";
import { calledMethod, FUNCTIONS, namesWithin, propertyOf } from "../shared/tree.ts";

type Node = ESTree.Node;
type Call = ESTree.CallExpression;

const CUTTERS: ReadonlySet<string | null> = new Set(["slice", "substring"]);
const KEEPERS: ReadonlySet<string | null> = new Set([
  "at",
  "join",
  "replace",
  "replaceAll",
  "slice",
  "substring",
  "toString",
  "trim",
  "trimEnd",
]);
const ANSWER_FIELDS: ReadonlySet<string | null> = new Set(["body", "text"]);
const PRINTERS: ReadonlySet<string | null> = new Set(["console"]);
const ERRORS = /Error$/u;
const WRITERS = /^process\.std(?:err|out)\.write$/u;

const isJson = (call: Call, method: string): boolean =>
  calledMethod(call) === method && receiverOf(call) === "JSON";

const readsAnswer = (node: Node, reader: string): boolean =>
  node.type === "CallExpression" && calledMethod(node) === reader && node.arguments.length === 0;

function isAnswerText(context: Context, node: Node): boolean {
  const source = sourceOf(context, node);

  if (readsAnswer(source, "text")) return true;
  if (source.type !== "CallExpression" || source.callee.type !== "MemberExpression") return false;

  const { object } = source.callee;

  if (CUTTERS.has(calledMethod(source)) && ANSWER_FIELDS.has(propertyOf(object))) return true;

  return KEEPERS.has(calledMethod(source)) && isAnswerText(context, object);
}

function printsWhole(context: Context, call: Call): boolean {
  const [value] = call.arguments;

  if (value === undefined || !isJson(call, "stringify")) return false;
  return (
    readsAnswer(sourceOf(context, value), "json") ||
    (value.type === "Identifier" && initOf(context, value)?.type === "AwaitExpression")
  );
}

function quotesAnswer(context: Context, node: Node): boolean {
  const quotes = (part: Node): boolean => quotesAnswer(context, part);

  if (isAnswerText(context, node)) return true;

  if (node.type === "LogicalExpression" || node.type === "BinaryExpression") {
    return quotes(node.left) || quotes(node.right);
  }
  if (node.type === "ConditionalExpression") {
    return quotes(node.consequent) || quotes(node.alternate);
  }
  if (node.type === "ArrayExpression") {
    return node.elements.some((each) => each !== null && quotes(each));
  }
  if (node.type !== "CallExpression") return false;

  const { callee } = node;
  const cuts = KEEPERS.has(calledMethod(node)) && callee.type === "MemberExpression";
  const isString = callee.type === "Identifier" && callee.name === "String";

  return (
    printsWhole(context, node) ||
    (cuts && quotes(callee.object)) ||
    (isString && node.arguments.some((passed) => quotes(passed)))
  );
}

function handlerOf(call: Call): Node | null {
  const chained = call.parent;
  const outer = chained.parent;
  const [first, second] = outer?.type === "CallExpression" ? outer.arguments : [];

  if (propertyOf(chained) === "catch") return first ?? null;
  if (propertyOf(chained) === "then" && second !== undefined) return second;

  for (let inner: Node = call; inner.parent !== null; inner = inner.parent) {
    const parent: Node = inner.parent;

    if (FUNCTIONS.has(parent.type)) return null;
    if (parent.type === "TryStatement" && parent.block === inner && parent.handler !== null) {
      return parent.handler;
    }
  }

  return null;
}

function caughtUnsaid(call: Call): boolean {
  const handler = handlerOf(call);

  if (handler === null) return false;

  const error =
    handler.type === "CatchClause" ? handler.param : "params" in handler ? handler.params[0] : null;
  const body = "body" in handler ? handler.body : null;

  return !(
    error?.type === "Identifier" &&
    body !== null &&
    "type" in body &&
    namesWithin(body, error.name)
  );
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
    const checkSaid = (passed: ReadonlyArray<Node>): void => {
      for (const part of passed) {
        if (quotesAnswer(context, part)) context.report({ node: part, messageId: "quoted" });
      }
    };

    return {
      TemplateLiteral({ expressions }) {
        checkSaid(expressions);
      },
      NewExpression({ callee, arguments: passed }) {
        if (callee.type === "Identifier" && ERRORS.test(callee.name)) checkSaid(passed);
      },
      CallExpression(call) {
        const [value] = call.arguments;

        if (
          PRINTERS.has(receiverOf(call)) ||
          WRITERS.test(context.sourceCode.getText(call.callee))
        ) {
          checkSaid(call.arguments);
        }

        const parses =
          isJson(call, "parse") &&
          value !== undefined &&
          (ANSWER_FIELDS.has(propertyOf(value)) || isAnswerText(context, value));
        const decodes =
          readsAnswer(call, "json") &&
          receiverOf(call) !== "z" &&
          (call.parent.type === "AwaitExpression" ||
            call.parent.type === "ReturnStatement" ||
            call.parent.type === "ArrowFunctionExpression" ||
            propertyOf(call.parent) === "then");

        if ((decodes || parses) && !caughtUnsaid(call)) {
          context.report({ node: call, messageId: "decoded" });
        }
      },
    };
  },
});
