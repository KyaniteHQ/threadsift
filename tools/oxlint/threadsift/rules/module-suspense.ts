import { defineRule } from "@oxlint/plugins";

import type { Node } from "../shared/react-code.ts";
import { isFunction, nodesIn, variableOf } from "../shared/react-code.ts";

export const moduleSuspenseRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description: "Refuse to suspend on code that may be loaded or may not be needed.",
    },
    messages: {
      always:
        "This suspends on every render, also when nothing it loads is drawn. Call use only in the branch that needs the module, after asking whether the module has loaded already.",
      loaded:
        "use suspends for one render even when the module has loaded, and React then holds the screen back for 300 ms. Keep the loaded module in a variable and write loaded ?? use(loading).",
    },
  },
  createOnce(context) {
    return {
      CallExpression(node) {
        if (node.callee.type !== "Identifier" || node.callee.name !== "use") return;
        const [resource] = node.arguments;
        if (
          resource === undefined ||
          (resource.type === "Identifier" && /^[A-Z]/u.test(resource.name))
        ) {
          return;
        }
        let branch = false;
        for (let at: Node = node; at.parent !== null && !isFunction(at.parent); at = at.parent) {
          const parent: Node = at.parent;
          if (parent.type === "LogicalExpression" && parent.right === at) {
            branch = true;
            const asksLoaded = nodesIn(context, parent.left).some((each) => {
              const definition = variableOf(context, each)?.defs[0];
              return (
                definition?.parent?.type === "VariableDeclaration" &&
                definition.parent.kind === "let"
              );
            });
            if (asksLoaded) return;
          }
          if (parent.type === "ConditionalExpression" && parent.test !== at) branch = true;
          if (parent.type === "IfStatement" && parent.test !== at) branch = true;
        }
        context.report({ node, messageId: branch ? "loaded" : "always" });
      },
    };
  },
});
