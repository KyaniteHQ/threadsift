import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree } from "@oxlint/plugins";

import { definitionOf, isTrusted } from "../shared/bindings.ts";
import type { Name } from "../shared/bindings.ts";
import { methodOf, sourceOf, withoutTypes } from "../shared/const-source.ts";

const MOST_MODULES = 2;

const GUARDED = new Map([["src/core/kernel/failure-log.ts", new Set(["bestEffort"])]]);

function rootOf(callee: ESTree.Node): Name | null {
  const bare = withoutTypes(callee);

  if (bare.type === "MemberExpression") return rootOf(bare.object);

  return bare.type === "Identifier" ? bare : null;
}

function stepsOfCallback(callback: ESTree.Node | undefined): ReadonlyArray<Name> {
  if (callback?.type === "Identifier") return [callback];
  if (callback?.type !== "ArrowFunctionExpression") return [];

  return callback.body.type === "BlockStatement"
    ? callback.body.body.flatMap((statement) => stepsOfStatement(statement))
    : stepsOfCall(callback.body);
}

function stepsOfCall(expression: ESTree.Node): ReadonlyArray<Name> {
  const call = withoutTypes(expression);

  if (call.type === "AwaitExpression") return stepsOfCall(call.argument);
  if (call.type !== "CallExpression") return [];

  if (call.callee.type === "MemberExpression" && methodOf(call) === "then") {
    return [...stepsOfCall(call.callee.object), ...stepsOfCallback(call.arguments[0])];
  }

  const root = rootOf(call.callee);

  return root === null ? [] : [root];
}

function stepsOfStatement(statement: ESTree.Node): ReadonlyArray<Name> {
  if (statement.type === "IfStatement") return stepsOfStatement(statement.consequent);
  if (statement.type === "BlockStatement") {
    return statement.body.flatMap((inner) => stepsOfStatement(inner));
  }

  if (statement.type === "ReturnStatement") {
    return statement.argument?.type === "CallExpression" && methodOf(statement.argument) === "then"
      ? stepsOfCall(statement.argument)
      : [];
  }

  return statement.type === "ExpressionStatement" && statement.expression.type === "AwaitExpression"
    ? stepsOfCall(statement.expression)
    : [];
}

function stepsOfLoop(context: Context, loop: ESTree.ForOfStatement): ReadonlyArray<Name> {
  const listed = sourceOf(context, loop.right);
  const [declared] = loop.left.type === "VariableDeclaration" ? loop.left.declarations : [];

  if (listed.type !== "ArrayExpression" || declared?.id.type !== "Identifier") return [];

  const { name } = declared.id;

  return stepsOfStatement(loop.body).some((step) => step.name === name)
    ? listed.elements.flatMap((element) => (element === null ? [] : (rootOf(element) ?? [])))
    : [];
}

export const independentStepsRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Refuse a row of awaited steps of several modules in which one failure skips the rest.",
    },
    messages: {
      row: "When one of these steps throws, the later ones do not run, although each belongs to another module. Run each step on its own, report its failure and go on, as sweep() does (src/core/compose/sweep.ts), or with bestEffort.",
    },
  },
  createOnce(context) {
    const importedFrom = (step: Name): string | null => {
      const { type, parent } = definitionOf(context, step) ?? {};

      return type === "ImportBinding" && parent?.type === "ImportDeclaration"
        ? parent.source.value
        : null;
    };

    const judge = (found: ReadonlyArray<Name>): void => {
      const steps = found.filter((step) => !isTrusted(context, GUARDED, step));
      const modules = new Set(steps.flatMap((step) => importedFrom(step) ?? []));
      const [first] = steps;

      if (modules.size > MOST_MODULES && first !== undefined) {
        context.report({ node: first, messageId: "row" });
      }
    };

    return {
      BlockStatement(node) {
        if (node.parent.type !== "IfStatement") judge(stepsOfStatement(node));
      },
      ArrowFunctionExpression(node) {
        if (node.body.type === "CallExpression") judge(stepsOfCall(node.body));
      },
      ForOfStatement(node) {
        judge(stepsOfLoop(context, node));
      },
    };
  },
});
