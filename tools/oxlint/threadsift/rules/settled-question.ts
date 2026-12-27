import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree } from "@oxlint/plugins";

import { bodyNodes, functionAround, isBefore } from "../shared/node-walk.ts";
import type { Node } from "../shared/node-walk.ts";
import { setterOf } from "../shared/state-setters.ts";
import { requestIn } from "../shared/web-requests.ts";

const CONSTANT = /^[A-Z][A-Z\d_]*$/u;

function isConstant(value: Node | undefined): boolean {
  if (value?.type === "Identifier") return CONSTANT.test(value.name);

  return value?.type === "Literal" && value.value === null;
}

function isHandedOut(context: Context, state: ESTree.VariableDeclarator): boolean {
  const setter = state.id.type === "ArrayPattern" ? state.id.elements[1] : null;

  if (setter?.type !== "Identifier") return false;

  return context.sourceCode
    .getDeclaredVariables(state)
    .filter(({ name }) => name === setter.name)
    .flatMap(({ references }) => references.map(({ identifier }) => identifier.parent.type))
    .some((type) => type === "Property" || type === "JSXExpressionContainer");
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

        if (setter?.kind !== "state" || owner === null || owner.params.length === 0) return;

        if (!isConstant(call.arguments[0]) || !isHandedOut(context, setter.owner)) return;

        const afterWrite = bodyNodes(owner).some(
          (node) =>
            node.type === "AwaitExpression" &&
            isBefore(node, call) &&
            requestIn(context, node.argument, "write") !== null,
        );

        if (afterWrite) context.report({ node: call, messageId: "overtaken" });
      },
    };
  },
});
