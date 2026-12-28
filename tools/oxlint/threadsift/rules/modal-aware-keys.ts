import { defineRule } from "@oxlint/plugins";
import type { Context } from "@oxlint/plugins";

import type { Node } from "../shared/react-code.ts";
import {
  calleeName,
  functionAround,
  functionOf,
  globalPathOf,
  listenerOf,
  literalOf,
  nodesIn,
  pathOf,
  reached,
  valueOf,
} from "../shared/react-code.ts";

const ASKS = /\[open\]|:modal/u;
const SHORTCUT =
  /^(?:[a-z\d/?.,[\]]|key[a-z]|digit\d|slash|arrow(?:up|down|left|right)|page(?:up|down)|home|end)$/u;
const WHOLE_PAGE = /^(?:|document|document\.(?:body|documentElement)|body)$/u;

function isKey(context: Context, given: Node): boolean {
  const folds = /^to(?:Lower|Upper)Case$/u.test(calleeName(given) ?? "");
  const node =
    folds && given.type === "CallExpression" && given.callee.type === "MemberExpression"
      ? given.callee.object
      : given;

  return /(?:^|\.)(?:key|code)$/u.test(pathOf(context, node) ?? "");
}

function isShortcut(context: Context, node: Node | null): boolean {
  const literal = literalOf(context, node);

  return typeof literal === "string" && SHORTCUT.test(literal.toLowerCase());
}

function takesShortcut(context: Context, node: Node): boolean {
  if (node.type === "BinaryExpression") {
    return (
      (isKey(context, node.left) && isShortcut(context, node.right)) ||
      (isKey(context, node.right) && isShortcut(context, node.left))
    );
  }

  if (node.type === "SwitchStatement") {
    return (
      isKey(context, node.discriminant) && node.cases.some(({ test }) => isShortcut(context, test))
    );
  }

  if (node.type === "MemberExpression") {
    const actions = node.computed && isKey(context, node.property) ? node.object : null;
    const known = actions === null ? null : valueOf(context, actions);

    return (
      known?.type === "ObjectExpression" &&
      known.properties.some(
        (each) =>
          each.type === "Property" &&
          SHORTCUT.test(
            each.key.type === "Identifier" ? each.key.name : String(literalOf(context, each.key)),
          ),
      )
    );
  }

  if (node.type !== "CallExpression" || node.callee.type !== "MemberExpression") return false;

  const [asked] = node.arguments;

  return (
    asked !== undefined &&
    ["get", "has", "includes"].includes(calleeName(node) ?? "") &&
    isKey(context, asked) &&
    nodesIn(context, valueOf(context, node.callee.object)).some((each) => isShortcut(context, each))
  );
}

function asksDialog(context: Context, node: Node): boolean {
  if (node.type === "Identifier") return /modal|dialog/iu.test(node.name);

  const text =
    node.type === "TemplateElement" ? node.value.raw : String(literalOf(context, node) ?? "");

  if (node.type !== "TemplateElement" && node.type !== "Literal") return false;

  const call = node.parent?.type === "TemplateLiteral" ? node.parent.parent : node.parent;

  return ASKS.test(text) && (call === null || calleeName(call ?? node) !== "closest");
}

export const modalAwareKeysRule = defineRule({
  meta: {
    type: "problem",
    docs: { description: "Require the shortcuts of the whole document to ask for an open dialog." },
    messages: {
      behind:
        "These shortcuts are heard while a dialog is open and focus is on the page, so they act behind the dialog. Do nothing while topmostModal() (web/src/base/topmost-modal.ts) finds one.",
    },
  },
  createOnce(context) {
    return {
      CallExpression(node) {
        const handler = functionOf(
          context,
          listenerOf(context, node, ["keydown", "keyup", "keypress"]),
        );
        const target =
          node.callee.type === "MemberExpression" ? globalPathOf(context, node.callee.object) : "";

        if (handler === null || !(WHOLE_PAGE.test(target) || target === "window")) return;

        const heard = reached(context, [handler]);
        const around = functionAround(node);
        const setup = around === null ? [] : nodesIn(context, around, { nested: false });

        if (
          heard.some((each) => takesShortcut(context, each)) &&
          ![...heard, ...setup].some((each) => asksDialog(context, each))
        ) {
          context.report({ node, messageId: "behind" });
        }
      },
    };
  },
});
