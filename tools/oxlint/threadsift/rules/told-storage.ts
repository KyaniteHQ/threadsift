import { defineRule } from "@oxlint/plugins";
import type { Context } from "@oxlint/plugins";

import { browserName } from "../shared/browser-names.ts";
import { nodesIn } from "../shared/node-walk.ts";
import type { Node } from "../shared/node-walk.ts";
import { localFunction } from "../shared/web-requests.ts";

const STORAGES = new Set(["localStorage", "sessionStorage"]);

const CALL_DEPTH = 2;

function usesStorage(context: Context, block: Node, depth = CALL_DEPTH): boolean {
  return [...nodesIn(block)].some((node) => {
    if (STORAGES.has(browserName(context, node) ?? "")) return true;

    const called = node.type === "CallExpression" ? localFunction(context, node.callee) : null;

    return called !== null && depth > 0 && usesStorage(context, called, depth - 1);
  });
}

export const toldStorageRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Refuse a try of its own around the browser storage: its catch answers an empty value, and the next save then erases what is stored.",
    },
    messages: {
      own: "A browser can refuse the storage for a moment, and an answer of this catch then looks like an empty storage. Read through readStorage (web/src/base/storage-change.ts), whose type refuses an unread value that also means empty, and write through changeStorage.",
    },
    schema: [],
  },
  createOnce(context) {
    return {
      TryStatement(attempt) {
        if (attempt.handler !== null && usesStorage(context, attempt.block)) {
          context.report({ node: attempt, messageId: "own" });
        }
      },
    };
  },
});
