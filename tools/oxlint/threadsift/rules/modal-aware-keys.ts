import { defineRule } from "@oxlint/plugins";

import type { Node } from "../shared/react-code.ts";
import { calleeName } from "../shared/react-code.ts";

const ASKS = /\[open\]|:modal/u;
const SHORTCUT = /^(?:[a-z/?]|Arrow(?:Up|Down|Left|Right))$/iu;

interface Found {
  listener: Node | null;
  asks: boolean;
  shortcuts: boolean;
}

export const modalAwareKeysRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description: "Require the shortcuts of the whole document to ask for an open dialog.",
    },
    messages: {
      behind:
        'These shortcuts are heard while a dialog is open and focus is on the page, so they act behind the dialog. Do nothing while document.querySelector("dialog:modal") finds one.',
    },
  },
  createOnce(context) {
    const found: Found = { listener: null, asks: false, shortcuts: false };

    return {
      before() {
        found.listener = null;
        found.asks = false;
        found.shortcuts = false;
      },
      Literal(node) {
        if (typeof node.value !== "string") return;
        found.asks ||= ASKS.test(node.value);
        found.shortcuts ||= node.parent.type === "BinaryExpression" && SHORTCUT.test(node.value);
      },
      TemplateElement(node) {
        found.asks ||= ASKS.test(node.value.raw);
      },
      CallExpression(node) {
        const [event] = node.arguments;
        if (
          calleeName(node) !== "addEventListener" ||
          event?.type !== "Literal" ||
          event.value !== "keydown"
        ) {
          return;
        }
        const target = node.callee.type === "MemberExpression" ? node.callee.object : null;
        if (
          target === null ||
          (target.type === "Identifier" && ["document", "window"].includes(target.name))
        ) {
          found.listener = node;
        }
      },
      "Program:exit"() {
        if (found.listener !== null && found.shortcuts && !found.asks) {
          context.report({ node: found.listener, messageId: "behind" });
        }
      },
    };
  },
});
