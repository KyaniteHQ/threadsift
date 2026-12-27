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
import { isUpdate, setterOf } from "../shared/state-setters.ts";
import { requestIn } from "../shared/web-requests.ts";

const CONSTANT = /^(?:[A-Z][A-Z\d_]*|undefined)$/u;

const SETTLERS = new Set(["catch", "finally", "then"]);

function isConstant(value: Node | undefined): boolean {
  if (value === undefined) return true;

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

function isAnswerOfWrite(context: Context, call: Node, owner: FunctionNode): boolean {
  const user = owner.parent;

  if (
    user?.type === "CallExpression" &&
    user.callee.type === "MemberExpression" &&
    SETTLERS.has(calledName(user) ?? "")
  ) {
    return requestIn(context, user.callee.object, "write") !== null;
  }

  return bodyNodes(owner).some(
    (node) =>
      node.type === "AwaitExpression" &&
      isBefore(node, call) &&
      requestIn(context, node.argument, "write") !== null,
  );
}

function actionAround(owner: FunctionNode): FunctionNode {
  const user = owner.parent;
  const outer =
    user?.type === "CallExpression" && SETTLERS.has(calledName(user) ?? "")
      ? functionAround(user)
      : null;

  return outer === null ? owner : actionAround(outer);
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
        const setter = setterOf(context, call.callee);
        const owner = functionAround(call);

        if (setter?.kind !== "state" || owner === null || !isConstant(call.arguments[0])) return;

        const action = actionAround(owner);

        if (action.params.length === 0 || !isSetElsewhere(context, setter.owner, action)) return;

        if (isAnswerOfWrite(context, call, owner)) {
          context.report({ node: call, messageId: "overtaken" });
        }
      },
    };
  },
});
