import { defineRule } from "@oxlint/plugins";
import type { ESTree } from "@oxlint/plugins";

import { withoutTypes } from "../shared/const-source.ts";
import { exportsValueFrom, importsValue } from "../shared/value-statements.ts";

function isCalledAtOnce(node: ESTree.Node): boolean {
  const { parent } = node;

  if (parent === null) return false;

  return parent.type === "CallExpression" || parent.type === "NewExpression"
    ? parent.callee === node
    : withoutTypes(parent) !== parent && isCalledAtOnce(parent);
}

function runsLater(node: ESTree.Node): boolean {
  let at: ESTree.Node | null = node.parent;

  while (at !== null) {
    if (
      at.type === "FunctionDeclaration" ||
      ((at.type === "FunctionExpression" || at.type === "ArrowFunctionExpression") &&
        !isCalledAtOnce(at))
    ) {
      return true;
    }

    at = at.parent;
  }

  return false;
}

export const lazyEntryRule = defineRule({
  meta: {
    type: "problem",
    docs: { description: "Refuse a module that the entry of the Worker loads at its start." },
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
      ImportExpression(node) {
        if (!runsLater(node)) context.report({ node, messageId: "loaded" });
      },
    };
  },
});
