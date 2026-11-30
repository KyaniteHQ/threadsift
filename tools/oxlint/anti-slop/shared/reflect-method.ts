import { defineRule, type ESTree, type SourceCode } from "@oxlint/plugins";

import { resolveVariable } from "./scope.ts";

function isGlobalReflect(sourceCode: SourceCode, expression: ESTree.Expression): boolean {
  if (expression.type !== "Identifier" || expression.name !== "Reflect") return false;
  if (sourceCode.isGlobalReference(expression)) return true;
  const variable = resolveVariable(sourceCode, expression);
  return variable === null || variable.defs.length === 0;
}

function isGlobalReflectMethodCall(
  sourceCode: SourceCode,
  callee: ESTree.Expression,
  methodName: string,
): boolean {
  if (!("property" in callee) || !("object" in callee) || !("computed" in callee)) return false;
  if (!isGlobalReflect(sourceCode, callee.object)) return false;
  const property = callee.property;
  return callee.computed
    ? property.type === "Literal" && property.value === methodName
    : property.type === "Identifier" && property.name === methodName;
}

export function reflectMethodRule({
  method,
  messageId,
  description,
  message,
}: {
  readonly method: "get" | "apply";
  readonly messageId: string;
  readonly description: string;
  readonly message: string;
}) {
  return defineRule({
    meta: { type: "problem", docs: { description }, messages: { [messageId]: message } },
    createOnce(context) {
      return {
        CallExpression(node) {
          if (node.callee.type === "Super" || node.callee.type === "V8IntrinsicExpression") return;
          if (isGlobalReflectMethodCall(context.sourceCode, node.callee, method)) {
            context.report({ node, messageId });
          }
        },
      };
    },
  });
}
