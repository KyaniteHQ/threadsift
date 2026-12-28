import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree } from "@oxlint/plugins";

import { definitionOf } from "../shared/bindings.ts";
import { valueOf } from "../shared/browser-names.ts";
import { calledName, contains, functionAround, memberName, nodesIn } from "../shared/node-walk.ts";
import type { Node } from "../shared/node-walk.ts";
import { importedFrom } from "../shared/web-requests.ts";

const INPUT_SCHEMA = /(?:Input|Request)(?:Schema)?$/u;

const TELLS = new Set(["safeParse", "safeParseAsync"]);

const THROWS = new Set(["parse", "parseAsync"]);

type Identifier = Extract<Node, { type: "Identifier" }>;

function checksInput(context: Context, { callee }: ESTree.CallExpression): boolean {
  if (callee.type !== "MemberExpression") return false;

  const schema = valueOf(context, callee.object);

  if (schema.type !== "Identifier") return false;

  const imported = importedFrom(context, definitionOf(context, schema));

  return INPUT_SCHEMA.test(imported?.name ?? schema.name);
}

function checksFields(context: Context, call: ESTree.CallExpression): boolean {
  const [given] = call.arguments;
  const input = given === undefined ? undefined : valueOf(context, given);

  return input?.type === "ObjectExpression"
    ? input.properties.length > 1 || input.properties.some(({ type }) => type === "SpreadElement")
    : checksInput(context, call);
}

function isLogged(node: Node): boolean {
  return (
    node.type === "CallExpression" &&
    node.callee.type === "MemberExpression" &&
    node.callee.object.type === "Identifier" &&
    node.callee.object.name === "console"
  );
}

function usesOf(context: Context, name: Identifier): ReadonlyArray<Identifier> {
  const declared = definitionOf(context, name)?.node;
  const scope = functionAround(name) ?? context.sourceCode.ast;

  return [...nodesIn(scope)].filter(
    (node): node is Identifier =>
      node.type === "Identifier" &&
      node.name === name.name &&
      node !== name &&
      definitionOf(context, node)?.node === declared,
  );
}

const MAKES_TEXT = new Set(["String", "prettifyError", "stringify"]);

const IGNORES = new Set(["ExpressionStatement", "IfStatement", "UnaryExpression"]);

const PASSES_ON = new Set([
  "ArrayExpression",
  "ChainExpression",
  "ConditionalExpression",
  "LogicalExpression",
  "SpreadElement",
  "TemplateLiteral",
]);

const COUNTS = new Set(["length", "size"]);

function tellsMore(context: Context, problem: Node): boolean {
  const { parent } = problem;

  if (parent === null || IGNORES.has(parent.type)) return false;

  if (PASSES_ON.has(parent.type)) return tellsMore(context, parent);

  if (parent.type === "MemberExpression" && parent.object === problem) {
    return !COUNTS.has(memberName(parent) ?? "") && tellsMore(context, parent);
  }

  if (parent.type === "CallExpression") {
    if (parent.callee === problem || MAKES_TEXT.has(calledName(parent) ?? "")) {
      return tellsMore(context, parent);
    }

    return !isLogged(parent);
  }

  return (
    parent.type !== "VariableDeclarator" ||
    [...nodesIn(parent.id)].some(
      (name) =>
        name.type === "Identifier" &&
        usesOf(context, name).some((use) => !contains(parent, use) && tellsMore(context, use)),
    )
  );
}

function wantsOnlyData(use: Identifier): boolean {
  const test = use.parent;
  const choice = test.type === "MemberExpression" ? test.parent : null;

  return (
    test.type === "MemberExpression" &&
    memberName(test) === "success" &&
    choice?.type === "ConditionalExpression" &&
    choice.test === test &&
    memberName(choice.consequent) === "data" &&
    (choice.parent.type === "ReturnStatement" || choice.parent.type === "ArrowFunctionExpression")
  );
}

function namesProblem(context: Context, name: Identifier): boolean {
  const uses = usesOf(context, name);

  return (
    uses.some((use) => wantsOnlyData(use)) ||
    uses.some(({ parent }) =>
      parent.type === "MemberExpression"
        ? memberName(parent) === "error" && tellsMore(context, parent)
        : parent.type !== "UnaryExpression" && parent.type !== "ExpressionStatement",
    )
  );
}

function takesProblem(pattern: ESTree.ObjectPattern): boolean {
  return pattern.properties.some(
    (property) =>
      property.type === "RestElement" ||
      (property.key.type === "Identifier" && property.key.name === "error"),
  );
}

function losesProblem(context: Context, check: Node): boolean {
  const { parent } = check;

  if (parent?.type === "AwaitExpression") return losesProblem(context, parent);

  if (parent?.type === "MemberExpression") {
    return memberName(parent) !== "error" || !tellsMore(context, parent);
  }

  if (parent?.type !== "VariableDeclarator") return parent?.type === "ExpressionStatement";

  return parent.id.type === "ObjectPattern"
    ? !takesProblem(parent.id)
    : parent.id.type === "Identifier" && !namesProblem(context, parent.id);
}

function catchAround(check: Node): ESTree.CatchClause | null {
  const owner = functionAround(check);

  for (let at = check.parent; at !== null && at !== owner; at = at.parent) {
    if (at.type === "TryStatement" && at.handler !== null && contains(at.block, check)) {
      return at.handler;
    }
  }

  return null;
}

function swallowsProblem(context: Context, { param, body }: ESTree.CatchClause): boolean {
  return (
    param?.type !== "Identifier" ||
    ![...nodesIn(body)].some(
      (node) =>
        node.type === "Identifier" &&
        node.name === param.name &&
        (tellsMore(context, node) || node.parent.type === "BinaryExpression"),
    )
  );
}

export const namedFieldRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Require a check of several typed fields to say which one is wrong: one refusal for all of them leaves the person to guess.",
    },
    messages: {
      unnamed:
        "This checks several fields at once and throws away which of them is wrong, so the screen can only say that something is. Read the field from error.issues and show the problem beside it, as use-grok-bot-form.ts does.",
    },
    schema: [],
  },
  createOnce(context) {
    return {
      CallExpression(call) {
        const name = calledName(call) ?? "";

        if (!TELLS.has(name) && !THROWS.has(name)) return;

        if (!checksFields(context, call)) return;

        const caught = THROWS.has(name) ? catchAround(call) : null;
        const lost = TELLS.has(name)
          ? losesProblem(context, call)
          : caught !== null && swallowsProblem(context, caught);

        if (lost) context.report({ node: call, messageId: "unnamed" });
      },
    };
  },
});
