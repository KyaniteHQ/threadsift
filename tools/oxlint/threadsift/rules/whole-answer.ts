import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree } from "@oxlint/plugins";
import { z } from "zod";

import { definitionOf } from "../shared/bindings.ts";
import { valueOf } from "../shared/browser-names.ts";
import {
  calledName,
  functionAround,
  isBefore,
  isFunction,
  leaves,
  memberName,
  nodesIn,
  unwrapped,
} from "../shared/node-walk.ts";
import type { Node } from "../shared/node-walk.ts";
import {
  answersNothing,
  importedFrom,
  mentions,
  requestOf,
  settledCall,
} from "../shared/web-requests.ts";

const OptionsSchema = z.object({ refusalsOnly: z.boolean().default(false) });

const PARSES = /\b(?:parsedFrom|parsedBody|resultFrom|parsedOrNull|safeParse|parse)\(|\.json\(\)/u;

type Identifier = Extract<Node, { type: "Identifier" }>;

function answerDropped(expression: Node): boolean {
  if (expression.type === "AwaitExpression" || expression.type === "UnaryExpression") {
    return answerDropped(expression.argument);
  }

  if (expression.type !== "CallExpression" || expression.callee.type !== "MemberExpression") {
    return true;
  }

  const name = calledName(expression);
  const [next] = expression.arguments;

  if (name === "then" && (next === undefined || !isFunction(next) || next.params.length > 0)) {
    return false;
  }

  return answerDropped(expression.callee.object);
}

function promiseOf(expression: Node): Node {
  return expression.type === "AwaitExpression" || expression.type === "UnaryExpression"
    ? promiseOf(expression.argument)
    : expression;
}

function tellsResult(context: Context, callee: Identifier): boolean {
  const imported = importedFrom(context, definitionOf(context, callee));

  return (
    imported !== null &&
    mentions(imported.file, imported.name, PARSES) &&
    !answersNothing(imported.file, imported.name)
  );
}

function dropsBody(context: Context, { expression }: ESTree.ExpressionStatement): boolean {
  const { call } = settledCall(promiseOf(expression));

  return (
    call?.callee.type === "Identifier" &&
    requestOf(context, call) === "write" &&
    tellsResult(context, call.callee) &&
    answerDropped(expression)
  );
}

const CONSTANT = /^[A-Z][A-Z\d_]*$/u;

function names(node: Node, name: string): boolean {
  return [...nodesIn(node)].some((each) => each.type === "Identifier" && each.name === name);
}

const FIRST_SUCCESS = 200;

const PAST_SUCCESS = new Set([300, 400]);

const ORDERED: ReadonlyMap<string, Readonly<{ atOrAbove: boolean; shift: number }>> = new Map([
  [">=", { atOrAbove: true, shift: 0 }],
  [">", { atOrAbove: true, shift: 1 }],
  ["<", { atOrAbove: false, shift: 0 }],
  ["<=", { atOrAbove: false, shift: 1 }],
]);

function isSuccess(context: Context, node: Node): boolean {
  const given = numberOf(context, node);

  return given !== null && given >= FIRST_SUCCESS && given < 300;
}

type Comparison = Extract<Node, { type: "BinaryExpression" }>;

function numberOf(context: Context, node: Node): number | null {
  const value = node.type === "Identifier" ? valueOf(context, node) : node;

  return value.type === "Literal" && typeof value.value === "number" ? value.value : null;
}

function splits(context: Context, { operator, right }: Comparison): "success" | "refusal" | null {
  const given = numberOf(context, right);

  if (given === null) return null;

  const order = ORDERED.get(operator);

  if (order === undefined) {
    if (given < FIRST_SUCCESS || given >= 300) return null;

    return operator === "===" || operator === "==" ? "success" : "refusal";
  }

  const edge = given + order.shift;

  if (edge === FIRST_SUCCESS) return order.atOrAbove ? "success" : "refusal";

  if (!PAST_SUCCESS.has(edge)) return null;

  return order.atOrAbove ? "refusal" : "success";
}

const ANSWER_NAME = /response|reply|answer/iu;

function namesAnswer(node: Node): boolean {
  if (node.type === "MemberExpression") {
    return ANSWER_NAME.test(memberName(node) ?? "") || namesAnswer(node.object);
  }

  return node.type === "Identifier" && ANSWER_NAME.test(node.name);
}

function comesFromRequest(context: Context, identifier: Identifier): boolean {
  const definition = definitionOf(context, identifier);

  if (definition?.type === "Parameter") {
    return context.sourceCode.getText(definition.name).endsWith(": Response");
  }

  const made = definition?.node.type === "VariableDeclarator" ? definition.node.init : null;

  if (made?.type !== "AwaitExpression" || made.argument.type !== "CallExpression") return false;

  const { callee } = made.argument;

  return (
    (callee.type === "Identifier" && callee.name === "fetch") ||
    requestOf(context, made.argument) !== null
  );
}

function isResponse(context: Context, object: Node): boolean {
  let root = object;

  while (root.type === "MemberExpression") root = root.object;

  return namesAnswer(object) || (root.type === "Identifier" && comesFromRequest(context, root));
}

function isName(node: Node): boolean {
  const { parent } = node;

  return (
    (parent?.type === "MemberExpression" && parent.property === node && !parent.computed) ||
    (parent?.type === "Property" && parent.key === node && !parent.shorthand) ||
    (parent?.type === "VariableDeclarator" && parent.id === node)
  );
}

function askedOf(context: Context, given: Node, member: "ok" | "status"): string | null {
  const node = given.type === "Identifier" && !isName(given) ? valueOf(context, given) : given;

  if (node.type !== "MemberExpression" || memberName(node) !== member) return null;

  let { object } = node;

  if (member === "ok" && !isResponse(context, object)) return null;

  while (object.type === "MemberExpression") ({ object } = object);

  return object.type === "Identifier" ? object.name : null;
}

function testedResponse(context: Context, test: Node, refused: boolean): string | null {
  const given = test.type === "Identifier" ? valueOf(context, test) : test;

  if (given.type === "UnaryExpression" && given.operator === "!") {
    return testedResponse(context, given.argument, !refused);
  }

  if (given.type === "LogicalExpression" && given.operator === (refused ? "||" : "&&")) {
    return (
      testedResponse(context, given.left, refused) ?? testedResponse(context, given.right, refused)
    );
  }

  if (given.type !== "BinaryExpression") return refused ? null : askedOf(context, given, "ok");

  return splits(context, given) === (refused ? "refusal" : "success")
    ? askedOf(context, given.left, "status")
    : null;
}

function isFixed(context: Context, given: Node): boolean {
  const node = unwrapped(given);

  if (node.type === "Identifier") {
    return CONSTANT.test(node.name) || valueOf(context, node).type === "ObjectExpression";
  }

  if (node.type === "ConditionalExpression") {
    return isFixed(context, node.consequent) && isFixed(context, node.alternate);
  }

  if (node.type === "ObjectExpression") {
    return node.properties.every(
      (property) => property.type === "Property" && isFixed(context, property.value),
    );
  }

  return (
    node.type === "NewExpression" ||
    (node.type === "Literal" && (typeof node.value === "string" || typeof node.value === "boolean"))
  );
}

function endingOf(statement: Node | null): Node | null {
  const last = statement?.type === "BlockStatement" ? statement.body.at(-1) : statement;

  return last?.type === "ReturnStatement" || last?.type === "ThrowStatement" ? last.argument : null;
}

function decides(node: Node): boolean {
  for (let at = node; !isFunction(at) && at.parent !== null; at = at.parent) {
    const { parent } = at;

    if (
      parent.type === "ReturnStatement" ||
      parent.type === "ThrowStatement" ||
      (parent.type === "VariableDeclarator" && parent.init === at) ||
      (parent.type === "SwitchStatement" && parent.discriminant === at) ||
      ((parent.type === "IfStatement" || parent.type === "ConditionalExpression") &&
        parent.test === at)
    ) {
      return true;
    }
  }

  return false;
}

function isWithin(node: Node, outer: Node): boolean {
  return node.range[0] >= outer.range[0] && node.range[1] <= outer.range[1];
}

function isAliased(node: Node): boolean {
  return (
    node.type === "MemberExpression" &&
    node.parent.type === "VariableDeclarator" &&
    node.parent.id.type === "Identifier"
  );
}

function toldApart(
  context: Context,
  at: Node,
  response: string,
  answered: ReadonlyArray<Node>,
): boolean {
  const owner = functionAround(at);

  return (
    owner !== null &&
    [...nodesIn(owner)].some(
      (node) =>
        askedOf(context, node, "status") === response &&
        !isAliased(node) &&
        !(node.parent?.type === "BinaryExpression" && splits(context, node.parent) !== null) &&
        !answered.some((each) => isWithin(node, each)) &&
        decides(node),
    )
  );
}

function hidesRefusal(
  context: Context,
  result: Node | null,
  response: string | null,
  answered: ReadonlyArray<Node>,
): boolean {
  return (
    result !== null &&
    response !== null &&
    isFixed(context, result) &&
    !names(result, response) &&
    !toldApart(context, result, response, answered)
  );
}

function after(statement: ESTree.IfStatement): ReadonlyArray<Node> {
  const { parent } = statement;

  return parent.type === "BlockStatement"
    ? parent.body.filter((each) => isBefore(statement, each))
    : [];
}

function collapsedBranch(context: Context, branch: ESTree.IfStatement) {
  const { test, consequent, alternate } = branch;
  const refused = testedResponse(context, test, true);
  const answered = testedResponse(context, test, false);
  const [side, response] = refused === null ? [alternate, answered] : [consequent, refused];

  if (side === null || response === null || names(side, response)) return null;

  const result = endingOf(side);
  const other = refused === null ? consequent : alternate;
  const success = [
    ...(other === null ? [] : [other]),
    ...(refused !== null && leaves(consequent) ? after(branch) : []),
  ];

  return hidesRefusal(context, result, response, success) ? result : null;
}

function collapsedAfter(context: Context, branch: ESTree.IfStatement): Node | null {
  const { parent, test, consequent } = branch;
  const response = testedResponse(context, test, false);

  if (response === null || parent.type !== "BlockStatement" || !leaves(consequent)) return null;

  const rest = after(branch);
  const result = endingOf(rest.at(-1) ?? null);

  return hidesRefusal(context, result, response, [consequent]) &&
    !rest.some((each) => names(each, response))
    ? result
    : null;
}

function collapsedCase(context: Context, choice: ESTree.SwitchStatement) {
  const { discriminant, cases } = choice;
  const response = askedOf(context, discriminant, "status");
  const tellsApart = cases.some(({ test }) => test !== null && !isSuccess(context, test));
  const otherwise = cases.find(({ test }) => test === null)?.consequent.at(-1) ?? null;
  const result = endingOf(otherwise);

  return !tellsApart && hidesRefusal(context, result, response, [choice]) ? result : null;
}

function answersOnlyWhether(context: Context, argument: Node): boolean {
  const value = argument.type === "Identifier" ? valueOf(context, argument) : argument;

  return (
    askedOf(context, value, "ok") !== null ||
    (value.type === "BinaryExpression" && testedResponse(context, value, false) !== null)
  );
}

export const wholeAnswerRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Refuse code that throws away what an answer says: the reason of a refusal, or the body a write was asked for.",
    },
    messages: {
      discarded:
        "This write answers with a body that says what happened, and the caller throws it away. Use the answer, or call a request that expects no body.",
      refusal:
        "This gives the same result for every refusal and does not look at the response, so the person cannot tell a wrong input from a server that is down. Choose the result from response.status or from the code in the body.",
    },
    schema: [
      {
        type: "object",
        properties: { refusalsOnly: { type: "boolean" } },
        additionalProperties: false,
      },
    ],
  },
  createOnce(context) {
    return {
      ExpressionStatement(statement) {
        if (
          !OptionsSchema.parse(context.options[0] ?? {}).refusalsOnly &&
          dropsBody(context, statement)
        ) {
          context.report({ node: statement, messageId: "discarded" });
        }
      },
      IfStatement(branch) {
        const node = collapsedBranch(context, branch) ?? collapsedAfter(context, branch);

        if (node !== null) context.report({ node, messageId: "refusal" });
      },
      ConditionalExpression({ test, consequent, alternate }) {
        const refused = testedResponse(context, test, true);
        const node = refused === null ? alternate : consequent;
        const other = refused === null ? consequent : alternate;

        if (hidesRefusal(context, node, refused ?? testedResponse(context, test, false), [other])) {
          context.report({ node, messageId: "refusal" });
        }
      },
      SwitchStatement(choice) {
        const node = collapsedCase(context, choice);

        if (node !== null) context.report({ node, messageId: "refusal" });
      },
      ReturnStatement({ argument }) {
        if (argument !== null && answersOnlyWhether(context, argument)) {
          context.report({ node: argument, messageId: "refusal" });
        }
      },
    };
  },
});
