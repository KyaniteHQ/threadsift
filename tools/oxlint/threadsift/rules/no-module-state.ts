import { defineRule } from "@oxlint/plugins";

export const noModuleStateRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Refuse a module variable that changes: every request and every Instance in the process shares it, and it outlives the settings it was made from.",
    },
    messages: {
      shared:
        "This variable belongs to the module, so it lives as long as the process or the isolate and keeps a value made from settings that have changed since. Make the value where it is used, or hold it in an object that its owner creates and passes on.",
    },
  },
  createOnce(context) {
    return {
      VariableDeclaration(declaration) {
        const { parent } = declaration;
        const atTop = parent.type === "Program" || parent.type === "ExportNamedDeclaration";

        if (atTop && (declaration.kind === "let" || declaration.kind === "var")) {
          context.report({ node: declaration, messageId: "shared" });
        }
      },
    };
  },
});
