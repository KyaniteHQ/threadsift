import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree } from "@oxlint/plugins";

import { isFunction } from "../shared/jsx.ts";
import { memberName, readOf, usesOf } from "../shared/values.ts";

const EACH =
  /^(?:find|findIndex|findLast|findLastIndex|some|filter|forEach|flatMap|map|reduce|indexOf|lastIndexOf|includes)$/u;
const ONLY_ITSELF = /^:focus(?:-visible)?$/u;

function methodOf(call: ESTree.CallExpression): string | null {
  return call.callee.type === "MemberExpression" ? memberName(call.callee) : null;
}

function isFocused(context: Context, node: ESTree.Node): boolean {
  return readOf(context, node)?.name === "activeElement";
}

function isEachCall(node: ESTree.Node | null): boolean {
  return node?.type === "CallExpression" && EACH.test(methodOf(node) ?? "");
}

function isAskedOfEach(context: Context, node: ESTree.Node): boolean {
  let child = node;
  let at = node.parent;

  while (at !== null) {
    if (isFunction(at)) {
      const named = at.parent?.type === "VariableDeclarator" ? at.parent.id : at.id;

      return (
        isEachCall(at.parent) ||
        (named?.type === "Identifier" &&
          usesOf(context, named).some((use) => isEachCall(use.parent)))
      );
    }

    if (
      (at.type === "ForStatement" ||
        at.type === "ForOfStatement" ||
        at.type === "WhileStatement") &&
      at.body === child
    ) {
      return true;
    }

    child = at;
    at = at.parent;
  }

  return false;
}

export const focusPlaceRule = defineRule({
  meta: {
    type: "problem",
    docs: { description: "The place of the focus in a list counts every control of a row." },
    messages: {
      place:
        "This finds a row only when one exact element has the focus, so from another control in the row it finds none and -1 moves to the wrong end. Ask which row contains document.activeElement, with contains() or closest().",
    },
  },
  createOnce(context) {
    return {
      BinaryExpression(node) {
        if (
          /^={2,3}$/u.test(node.operator) &&
          (isFocused(context, node.left) || isFocused(context, node.right)) &&
          isAskedOfEach(context, node)
        ) {
          context.report({ node, messageId: "place" });
        }
      },
      CallExpression(node) {
        const method = methodOf(node) ?? "";
        const [asked] = node.arguments;

        if (asked === undefined) return;

        const exact =
          method === "matches" &&
          asked.type === "Literal" &&
          ONLY_ITSELF.test(String(asked.value)) &&
          isAskedOfEach(context, node);

        if (exact || (EACH.test(method) && isFocused(context, asked))) {
          context.report({ node, messageId: "place" });
        }
      },
    };
  },
});
