import { defineRule } from "@oxlint/plugins";
import type { Context } from "@oxlint/plugins";

import { calledAs, definitionOf, originalName } from "../shared/bindings.ts";
import { browserName, valueOf } from "../shared/browser-names.ts";
import { calledName, memberName, nodesIn } from "../shared/node-walk.ts";
import type { Node } from "../shared/node-walk.ts";

const LOCAL = "localStorage";

const KEY_OF_DOOR = new Map([
  ["storeForBrowser", 1],
  ["storeInLibrary", 2],
]);

function writesTo(node: Node): Node | null {
  if (node.type === "CallExpression") {
    return node.callee.type === "MemberExpression" && memberName(node.callee) === "setItem"
      ? node.callee.object
      : null;
  }

  return node.type === "AssignmentExpression" && node.left.type === "MemberExpression"
    ? node.left.object
    : null;
}

function handsOver(node: Node): Node | null {
  const { parent } = node;

  if (parent?.type === "AssignmentPattern") return parent.right === node ? node : null;

  if (parent?.type === "Property") return parent.value === node ? node : null;

  if (parent?.type !== "CallExpression" || parent.callee === node) return null;

  return memberName(parent.callee) === "keys" ? null : node;
}

function choosesKey(context: Context, key: Node | undefined): boolean {
  if (key === undefined) return false;

  return [...nodesIn(key)].some((node) => {
    if (node.type === "Literal") return true;

    if (node.type === "TemplateElement") return /\w/u.test(node.value.raw);

    if (node.type !== "Identifier") return false;

    const { parent } = node;
    const isCalled = parent.type === "CallExpression" && parent.callee === node;

    return !isCalled && definitionOf(context, node)?.type !== "Parameter";
  });
}

function storesThroughDoor(context: Context, node: Node): boolean {
  if (node.type !== "CallExpression") return false;

  const key = KEY_OF_DOOR.get(calledAs(context, node));
  const [storage] = node.arguments;

  return (
    key !== undefined &&
    storage?.type === "Identifier" &&
    originalName(context, storage) === "local" &&
    choosesKey(context, node.arguments[key])
  );
}

function followsStorage(context: Context, node: Node): boolean {
  if (node.type !== "CallExpression" || calledName(node) !== "addEventListener") return false;

  const [name] = node.arguments;
  const event = name === undefined ? null : valueOf(context, name);

  return event?.type === "Literal" && event.value === "storage";
}

export const followedStorageRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Require the module that writes a localStorage key to hold its listener for the storage event: another tab changes the same key, and this tab keeps showing the old value.",
    },
    messages: {
      unfollowed:
        'Other tabs write this localStorage key too, and this module has no listener for the storage event, so an open tab keeps the old value. Export a function here that listens for "storage" and use it where the value is shown, or keep the value in sessionStorage.',
    },
    schema: [],
  },
  createOnce(context) {
    return {
      Program(program) {
        const nodes = [...nodesIn(program)];

        if (nodes.some((node) => followsStorage(context, node))) return;

        for (const node of nodes) {
          const storage = writesTo(node) ?? handsOver(node);

          if (
            storesThroughDoor(context, node) ||
            (storage !== null && browserName(context, storage) === LOCAL)
          ) {
            context.report({ node, messageId: "unfollowed" });
          }
        }
      },
    };
  },
});
