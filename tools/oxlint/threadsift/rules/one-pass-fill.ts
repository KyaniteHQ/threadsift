import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree } from "@oxlint/plugins";

import { definitionOf } from "../shared/bindings.ts";
import {
  bodyNodes,
  calledName,
  functionAround,
  isBefore,
  isFunction,
} from "../shared/node-walk.ts";
import type { FunctionNode, Node } from "../shared/node-walk.ts";
import { localFunction } from "../shared/web-requests.ts";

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

function pieceSource(call: ESTree.CallExpression): Node | null {
  if (call.callee.type !== "MemberExpression") return null;

  const { object } = call.callee;

  return calledName(call) === "join" &&
    object.type === "CallExpression" &&
    object.callee.type === "MemberExpression" &&
    calledName(object) === "split"
    ? object.callee.object
    : null;
}

function fillsItsText(context: Context, helper: FunctionNode): boolean {
  const [text] = helper.params;

  return (
    text?.type === "Identifier" &&
    bodyNodes(helper).some((node) => {
      const filled = node.type === "CallExpression" ? replacedText(context, node) : null;

      return filled?.type === "Identifier" && filled.name === text.name;
    })
  );
}

function filledText(context: Context, node: Node): Node | null {
  if (node.type !== "CallExpression") return null;

  const helper = node.callee.type === "Identifier" ? localFunction(context, node.callee) : null;

  return helper !== null && fillsItsText(context, helper)
    ? (node.arguments[0] ?? null)
    : replacedText(context, node);
}

function replacedText(context: Context, node: Node): Node | null {
  if (node.type !== "CallExpression" || node.callee.type !== "MemberExpression") return null;

  if (REPLACES.has(calledName(node) ?? "")) {
    return isFixed(context, node.arguments[1]) ? null : node.callee.object;
  }

  const pieces = pieceSource(node);

  return pieces === null || isFixed(context, node.arguments[0]) ? null : pieces;
}

const REPEATS = new Set(["forEach", "map", "reduce", "reduceRight"]);

function isRepeating(node: Node): boolean {
  for (let at = node.parent; at !== null; at = at.parent) {
    if (LOOPS.has(at.type)) return true;

    if (isFunction(at)) {
      return at.parent?.type === "CallExpression" && REPEATS.has(calledName(at.parent) ?? "");
    }
  }

  return false;
}

function assignedTo(node: Node): string | null {
  const { parent } = node;

  return parent?.type === "AssignmentExpression" && parent.left.type === "Identifier"
    ? parent.left.name
    : null;
}

function wasFilledBefore(context: Context, text: Node, call: Node): boolean {
  if (text.type !== "Identifier") return false;

  const definition = definitionOf(context, text);
  const source = definition?.node;

  if (
    source?.type === "VariableDeclarator" &&
    source.init !== null &&
    filledText(context, source.init) !== null
  ) {
    return true;
  }

  const owner = functionAround(call);

  return (
    owner !== null &&
    bodyNodes(owner).some(
      (node) =>
        isBefore(node, call) &&
        assignedTo(node) === text.name &&
        filledText(context, node) !== null,
    )
  );
}

function isRepeated(context: Context, call: Node, text: Node): boolean {
  if (filledText(context, text) !== null || wasFilledBefore(context, text, call)) return true;

  if (text.type !== "Identifier" || !isRepeating(call)) return false;

  const user = functionAround(call)?.parent;
  const folds =
    user?.type === "CallExpression" &&
    calledName(user)?.startsWith("reduce") === true &&
    definitionOf(context, text)?.type === "Parameter";

  return folds || assignedTo(call) === text.name;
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
        const text = filledText(context, call);

        if (text !== null && isRepeated(context, call, text)) {
          context.report({ node: call, messageId: "passes" });
        }
      },
    };
  },
});
