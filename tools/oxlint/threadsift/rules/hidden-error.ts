import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree } from "@oxlint/plugins";

import { definitionOf } from "../shared/bindings.ts";
import { functionAround, memberName, nodesIn, textOf } from "../shared/node-walk.ts";
import type { Node } from "../shared/node-walk.ts";

const COMPONENT = /^[A-Z]/u;

function isNothing(node: Node): boolean {
  if (node.type === "Literal") return node.value === null || node.value === "";

  return node.type === "Identifier" && node.name === "undefined";
}

function dropsError(property: ESTree.ObjectExpression["properties"][number]): boolean {
  return (
    property.type === "Property" &&
    property.key.type === "Identifier" &&
    property.key.name === "error" &&
    isNothing(property.value)
  );
}

function isKeptState(context: Context, copied: Node): boolean {
  if (copied.type === "MemberExpression") return true;

  return copied.type === "Identifier" && definitionOf(context, copied)?.type === "Variable";
}

function isAssign({ callee }: ESTree.CallExpression): boolean {
  return (
    memberName(callee) === "assign" &&
    callee.type === "MemberExpression" &&
    callee.object.type === "Identifier" &&
    callee.object.name === "Object"
  );
}

function copiedStates(copy: ESTree.ObjectExpression): ReadonlyArray<Node> {
  const { parent } = copy;

  if (parent.type === "CallExpression") return isAssign(parent) ? parent.arguments : [];

  return copy.properties.flatMap((property) =>
    property.type === "SpreadElement" ? [property.argument] : [],
  );
}

function isInComponent(node: Node): boolean {
  const owner = functionAround(node);

  return owner?.type === "FunctionDeclaration" && COMPONENT.test(owner.id?.name ?? "");
}

function isShownWhole(context: Context, choice: Node, shown: Node): boolean {
  const owner = functionAround(choice);

  if (owner === null || shown.type !== "MemberExpression") return false;

  const state = textOf(context, shown.object);

  return [...nodesIn(owner)].some(
    (node) => node.type === "JSXExpressionContainer" && textOf(context, node.expression) === state,
  );
}

function asksForError(test: Node): boolean {
  return [...nodesIn(test)].some((node) => memberName(node) === "error");
}

export const hiddenErrorRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Refuse a copy of a state that a component shows without its error: another action can set that error, and the press then seems to do nothing.",
    },
    messages: {
      hidden:
        "The state holds an error here and the screen does not show it, so a refused press looks like nothing happened. Clear the error in the state when it no longer applies, and pass the state on as it is.",
    },
    schema: [],
  },
  createOnce(context) {
    return {
      ObjectExpression(copy) {
        if (!copy.properties.some((property) => dropsError(property))) return;

        if (copiedStates(copy).some((copied) => isKeptState(context, copied))) {
          context.report({ node: copy, messageId: "hidden" });
        }
      },
      ConditionalExpression(choice) {
        const { test, consequent, alternate } = choice;
        const shown = isNothing(consequent) ? alternate : consequent;

        if (
          (isNothing(consequent) || isNothing(alternate)) &&
          memberName(shown) === "error" &&
          !asksForError(test) &&
          isInComponent(choice) &&
          !isShownWhole(context, choice, shown)
        ) {
          context.report({ node: choice, messageId: "hidden" });
        }
      },
    };
  },
});
