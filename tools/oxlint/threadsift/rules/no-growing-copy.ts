import { defineRule } from "@oxlint/plugins";
import type { ESTree } from "@oxlint/plugins";

type Callable = ESTree.Function | ESTree.ArrowFunctionExpression;

function enclosingFunction(node: ESTree.Node): Callable | null {
  let at: ESTree.Node | null = node.parent;

  while (at !== null) {
    if (
      at.type === "FunctionDeclaration" ||
      at.type === "FunctionExpression" ||
      at.type === "ArrowFunctionExpression"
    ) {
      return at;
    }

    at = at.parent;
  }

  return null;
}

function nameOf(owner: Callable): string | null {
  if (owner.type !== "ArrowFunctionExpression" && owner.id !== null) return owner.id.name;

  return owner.parent.type === "VariableDeclarator" && owner.parent.id.type === "Identifier"
    ? owner.parent.id.name
    : null;
}

function parameterNames(owner: Callable): ReadonlySet<string> {
  return new Set(
    owner.params.flatMap((parameter) => {
      const bound = parameter.type === "AssignmentPattern" ? parameter.left : parameter;

      return bound.type === "Identifier" ? [bound.name] : [];
    }),
  );
}

function copied(argument: ESTree.Node): ReadonlyArray<string> {
  if (argument.type !== "ArrayExpression" || argument.elements.length < 2) return [];

  return argument.elements.flatMap((element) =>
    element?.type === "SpreadElement" && element.argument.type === "Identifier"
      ? [element.argument.name]
      : [],
  );
}

export const noGrowingCopyRule = defineRule({
  meta: {
    type: "problem",
    docs: { description: "Refuse a recursion that copies its growing list at every step." },
    messages: {
      copied:
        "Each step copies the whole list that it got, so n steps cost n times n. Keep one list outside the recursion and push to it, or loop.",
    },
  },
  createOnce(context) {
    return {
      CallExpression(node) {
        if (node.callee.type !== "Identifier") return;

        const owner = enclosingFunction(node);

        if (owner === null || nameOf(owner) !== node.callee.name) return;

        const own = parameterNames(owner);

        for (const argument of node.arguments) {
          if (copied(argument).some((name) => own.has(name))) {
            context.report({ node: argument, messageId: "copied" });
          }
        }
      },
    };
  },
});
