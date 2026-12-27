import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree } from "@oxlint/plugins";

import { definitionOf } from "../shared/bindings.ts";
import { bodyOf, initOf, receiverOf, sourceOf, unwrapped } from "../shared/tool-calls.ts";
import { calledMethod, FUNCTIONS, namesWithin, propertyOf, someWithin } from "../shared/tree.ts";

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
const ANSWERS = /answer|repl(?:y|ied)|respon[sc]e|refus|^res$|^result$/iu;
const PRINTERS: ReadonlySet<string | null> = new Set(["console"]);
const ERRORS = /Error$/u;
const SAYS = /^(?:abort|die|fail|log|print|say|warn)$/u;
const WRITERS = /^process\.std(?:err|out)\.write$/u;

const isJson = (call: Call, method: string): boolean =>
  calledMethod(call) === method && receiverOf(call) === "JSON";

const readsAnswer = (node: Node, reader: string): boolean =>
  node.type === "CallExpression" && calledMethod(node) === reader && node.arguments.length === 0;

function takenFromAnswer(context: Context, node: Node): boolean {
  if (node.type !== "Identifier") return false;

  const declared = definitionOf(context, node)?.node;

  return (
    declared?.type === "VariableDeclarator" &&
    declared.id.type === "ObjectPattern" &&
    declared.init?.type === "AwaitExpression" &&
    declared.id.properties.some(
      (each) =>
        each.type === "Property" &&
        each.key.type === "Identifier" &&
        ANSWER_FIELDS.has(each.key.name) &&
        namesWithin(each.value, node.name),
    )
  );
}

function isAnswerField(context: Context, node: Node): boolean {
  if (node.type !== "MemberExpression" || !ANSWER_FIELDS.has(propertyOf(node))) return false;

  const owner = unwrapped(node.object);

  return (
    sourceOf(context, owner).type === "CallExpression" ||
    (owner.type === "Identifier" && ANSWERS.test(owner.name)) ||
    ANSWERS.test(propertyOf(owner) ?? "")
  );
}

function isAnswerText(context: Context, node: Node): boolean {
  const source = sourceOf(context, node);

  if (readsAnswer(source, "text") || isAnswerField(context, source)) return true;
  if (takenFromAnswer(context, source)) return true;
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
  if (node.type === "AwaitExpression") return quotes(node.argument);
  if (node.type === "ObjectExpression") {
    return node.properties.some((each) => each.type === "Property" && quotes(each.value));
  }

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
    (isJson(node, "stringify") && node.arguments.some((passed) => quotes(passed))) ||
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

const isSaid = (context: Context, call: Call): boolean =>
  PRINTERS.has(receiverOf(call)) || WRITERS.test(context.sourceCode.getText(call.callee));

function saysOf(context: Context, call: Call): ReadonlyArray<Node> {
  if (isSaid(context, call)) return call.arguments;
  if (call.callee.type !== "Identifier") return [];

  const body = bodyOf(context, call.callee);

  if (body === null) return SAYS.test(call.callee.name) ? call.arguments : [];
  if (!("params" in body)) return [];

  const { params } = body;

  return call.arguments.filter((_passed, at) => {
    const parameter = params[at];

    return parameter?.type === "Identifier" && says(context, body, parameter.name);
  });
}

function says(context: Context, body: Node, name: string): boolean {
  const names = (node: Node): boolean =>
    someWithin(
      node,
      (inner) =>
        inner.type === "Identifier" &&
        inner.name === name &&
        inner.parent?.type !== "MemberExpression",
    );

  return someWithin(
    body,
    (inner) =>
      (inner.type === "NewExpression" &&
        inner.callee.type === "Identifier" &&
        ERRORS.test(inner.callee.name) &&
        inner.arguments.some((passed) => names(passed))) ||
      (inner.type === "CallExpression" &&
        isSaid(context, inner) &&
        inner.arguments.some((passed) => names(passed))),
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

        checkSaid(saysOf(context, call));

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
