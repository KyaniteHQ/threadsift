import { defineRule } from "@oxlint/plugins";

import { exportsValueFrom, importsValue } from "../shared/value-statements.ts";

export const lazyEntryRule = defineRule({
  meta: {
    type: "problem",
    docs: { description: "Refuse a static import of a value in the entry of the Worker." },
    messages: {
      loaded:
        "Every start of the Worker compiles and runs what its entry imports, before the first event. Load the module with import() inside the event that needs it, and import only types here (docs/architecture/decisions-and-evidence.md, Worker startup).",
    },
  },
  createOnce(context) {
    return {
      ImportDeclaration(node) {
        if (importsValue(node)) context.report({ node, messageId: "loaded" });
      },
      ExportNamedDeclaration(node) {
        if (exportsValueFrom(node)) context.report({ node, messageId: "loaded" });
      },
      ExportAllDeclaration(node) {
        if (node.exportKind !== "type") context.report({ node, messageId: "loaded" });
      },
    };
  },
});
