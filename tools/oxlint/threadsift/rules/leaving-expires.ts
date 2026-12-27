import { defineRule } from "@oxlint/plugins";

import type { Node } from "../shared/react-code.ts";
import {
  calleeName,
  callsIn,
  functionAround,
  functionOf,
  names,
  nodesIn,
} from "../shared/react-code.ts";

interface Found {
  readonly calls: Set<string>;
  listeners: Array<Node>;
}

export const leavingExpiresRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description: "Require a way out of a phase that ends when the page leaves.",
    },
    messages: {
      stuck:
        "Only a page that comes back from the browser cache fires a persisted pageshow. A navigation that is stopped, refused or answered with 204 fires nothing, so the leaving phase stays for good. End it with a timer too, through useAfter (web/src/base/use-form.ts).",
    },
  },
  createOnce(context) {
    const found: Found = { calls: new Set(), listeners: [] };

    return {
      before() {
        found.calls.clear();
        found.listeners = [];
      },
      CallExpression(node) {
        found.calls.add(calleeName(node) ?? "");
        const [event, listener] = node.arguments;
        if (
          calleeName(node) !== "addEventListener" ||
          event?.type !== "Literal" ||
          event.value !== "pageshow"
        ) {
          return;
        }
        const heard = functionOf(context, listener);
        const effect = functionAround(node);
        if (heard === null || effect === null || !names(context, heard, "persisted")) return;
        const ends = callsIn(context, heard);
        if (
          nodesIn(context, effect, { nested: false }).every(
            (each) =>
              each.type !== "CallExpression" ||
              each.callee.type !== "Identifier" ||
              !ends.has(each.callee.name),
          )
        ) {
          found.listeners.push(node);
        }
      },
      "Program:exit"() {
        const { calls, listeners } = found;
        const holds = calls.has("useState") || calls.has("useReducer");
        const expires = calls.has("useAfter") || calls.has("setTimeout");
        if (holds && !expires) {
          for (const node of listeners) context.report({ node, messageId: "stuck" });
        }
      },
    };
  },
});
