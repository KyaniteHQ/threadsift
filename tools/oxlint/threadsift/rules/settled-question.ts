import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree } from "@oxlint/plugins";

import {
  bodyNodes,
  calledName,
  contains,
  functionAround,
  isBefore,
  isFunction,
} from "../shared/node-walk.ts";
import type { FunctionNode, Node } from "../shared/node-walk.ts";
import { isGuardedAfter, isUpdate, setterOf } from "../shared/state-setters.ts";
import { localFunction } from "../shared/web-requests.ts";

const CONSTANT = /^(?:[A-Z][A-Z\d_]*|undefined)$/u;

const SETTLERS = new Set(["catch", "finally", "then"]);

function isFixed(value: Node): boolean {
  return value.type === "Literal" || isConstant(value);
}

function isConstant(value: Node | undefined): boolean {
  if (value === undefined) return true;

  if (value.type === "ObjectExpression") {
    return value.properties.every(
      (property) => property.type === "Property" && isFixed(property.value),
    );
  }

  if (value.type === "Identifier") return CONSTANT.test(value.name);

  if (isFunction(value)) {
    return value.params.length === 0 && value.body !== null && isConstant(value.body);
  }

  return (
    value.type === "Literal" &&
    (value.value === null || value.value === false || value.value === "")
  );
}

function isSetElsewhere(
  context: Context,
  state: ESTree.VariableDeclarator,
  owner: FunctionNode,
): boolean {
  const setter = state.id.type === "ArrayPattern" ? state.id.elements[1] : null;

  if (setter?.type !== "Identifier") return false;

  return context.sourceCode
    .getDeclaredVariables(state)
    .filter(({ name }) => name === setter.name)
    .flatMap(({ references }) => references.map(({ identifier }) => identifier))
    .filter((identifier) => !contains(owner, identifier))
    .some(({ parent }) => {
      if (parent.type === "CallExpression") {
        const [value] = parent.arguments;

        return value !== undefined && !isConstant(value) && !isUpdate(value);
      }

      return parent.type === "Property" || parent.type === "JSXExpressionContainer";
    });
}

function isAfterWait(call: Node, owner: FunctionNode): boolean {
  const user = owner.parent;

  if (
    user?.type === "CallExpression" &&
    user.callee.type === "MemberExpression" &&
    SETTLERS.has(calledName(user) ?? "")
  ) {
    return true;
  }

  return bodyNodes(owner).some((node) => node.type === "AwaitExpression" && isBefore(node, call));
}

function waitedUntil(owner: FunctionNode, call: Node): number {
  const waits = bodyNodes(owner).filter(
    (node) => node.type === "AwaitExpression" && isBefore(node, call),
  );

  return waits.at(-1)?.range[1] ?? owner.range[0];
}

function actionAround(owner: FunctionNode): FunctionNode {
  const user = owner.parent;
  const outer =
    user?.type === "CallExpression" && SETTLERS.has(calledName(user) ?? "")
      ? functionAround(user)
      : null;

  return outer === null ? owner : actionAround(outer);
}

function resetIn(context: Context, call: ESTree.CallExpression): ESTree.VariableDeclarator | null {
  const setter = setterOf(context, call.callee);

  return setter?.kind === "state" && isConstant(call.arguments[0]) ? setter.owner : null;
}

function resetsThrough(context: Context, helper: Node): ESTree.VariableDeclarator | null {
  const called = helper.type === "Identifier" ? localFunction(context, helper) : null;

  if (called === null) return null;

  for (const node of bodyNodes(called)) {
    const state = node.type === "CallExpression" ? resetIn(context, node) : null;

    if (state !== null && !isGuardedAfter(context, node, called, called.range[0])) return state;
  }

  return null;
}

function settlingHelper(call: ESTree.CallExpression): Node | null {
  return call.callee.type === "MemberExpression" && SETTLERS.has(calledName(call) ?? "")
    ? (call.arguments.find((argument) => argument.type === "Identifier") ?? null)
    : null;
}

export const settledQuestionRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Refuse to reset a state to a constant after a write about one thing, when the screen can set that state in the meantime: the reset then closes what the person has opened since.",
    },
    messages: {
      overtaken:
        "While this write ran, the person can have set this state for another thing, and this resets it whatever it holds now. Pass a function that resets it only while it still names the thing of this write: (current) => (current === id ? null : current).",
    },
    schema: [],
  },
  createOnce(context) {
    return {
      CallExpression(call) {
        const owner = functionAround(call);

        if (owner === null) return;

        const helper = settlingHelper(call);

        if (helper !== null) {
          const reset = resetsThrough(context, helper);

          if (reset !== null && isSetElsewhere(context, reset, owner)) {
            context.report({ node: helper, messageId: "overtaken" });
          }

          return;
        }

        const state = resetIn(context, call) ?? resetsThrough(context, call.callee);

        if (state === null) return;

        const action = actionAround(owner);

        if (!isAfterWait(call, owner) || !isSetElsewhere(context, state, action)) return;

        if (!isGuardedAfter(context, call, action, waitedUntil(owner, call))) {
          context.report({ node: call, messageId: "overtaken" });
        }
      },
    };
  },
});
