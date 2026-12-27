import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree } from "@oxlint/plugins";

import { definitionOf } from "../shared/bindings.ts";
import { bodyNodes, calledName, functionAround, isFunction } from "../shared/node-walk.ts";
import type { FunctionNode, Node } from "../shared/node-walk.ts";

const REPLACES = new Set(["replace", "replaceAll"]);

const LOOPS = new Set([
  "ForStatement",
  "ForInStatement",
  "ForOfStatement",
  "WhileStatement",
  "DoWhileStatement",
]);

function usesOnlyMatch(context: Context, replacer: FunctionNode): boolean {
  return bodyNodes(replacer).every((node) => {
    if (node.type !== "Identifier") return true;

    const definition = definitionOf(context, node);

    return definition === null || definition.node === replacer;
  });
}

function isFixed(context: Context, node: Node | undefined): boolean {
  if (node === undefined || node.type === "Literal") return true;

  if (node.type === "TemplateLiteral") return node.expressions.length === 0;

  if (node.type === "TaggedTemplateExpression") return node.quasi.expressions.length === 0;

  return isFunction(node) && usesOnlyMatch(context, node);
}

function insertsValue(context: Context, node: Node): node is ESTree.CallExpression {
  return (
    node.type === "CallExpression" &&
    node.callee.type === "MemberExpression" &&
    REPLACES.has(calledName(node) ?? "") &&
    !isFixed(context, node.arguments[1])
  );
}

function isInLoop(node: Node): boolean {
  for (let at = node.parent; at !== null && !isFunction(at); at = at.parent) {
    if (LOOPS.has(at.type)) return true;
  }

  return false;
}

function isRepeated(context: Context, call: ESTree.CallExpression): boolean {
  if (call.callee.type !== "MemberExpression") return false;

  const { object } = call.callee;

  if (insertsValue(context, object)) return true;

  if (object.type !== "Identifier") return false;

  const { parent } = call;

  if (
    parent.type === "AssignmentExpression" &&
    parent.left.type === "Identifier" &&
    parent.left.name === object.name
  ) {
    return isInLoop(parent);
  }

  const owner = functionAround(call);
  const user = owner?.parent;

  return (
    definitionOf(context, object)?.type === "Parameter" &&
    user?.type === "CallExpression" &&
    calledName(user) === "reduce"
  );
}

export const onePassFillRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Refuse a text that is filled in more than one pass: a value put in by one pass can hold the mark that the next pass replaces.",
    },
    messages: {
      passes:
        "This replaces marks in a text that already holds inserted values, so a value that looks like a mark is replaced too. Fill all marks in one replaceAll with one pattern and a function that looks up each mark.",
    },
    schema: [],
  },
  createOnce(context) {
    return {
      CallExpression(call) {
        if (insertsValue(context, call) && isRepeated(context, call)) {
          context.report({ node: call, messageId: "passes" });
        }
      },
    };
  },
});
