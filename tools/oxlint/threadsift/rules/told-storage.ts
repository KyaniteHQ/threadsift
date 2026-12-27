import { defineRule } from "@oxlint/plugins";

import { browserName } from "../shared/browser-names.ts";
import { nodesIn } from "../shared/node-walk.ts";

const STORAGES = new Set(["localStorage", "sessionStorage"]);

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
        const reads = [...nodesIn(attempt.block)].some((node) =>
          STORAGES.has(browserName(context, node) ?? ""),
        );

        if (reads && attempt.handler !== null) context.report({ node: attempt, messageId: "own" });
      },
    };
  },
});
