import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree } from "@oxlint/plugins";

import { definitionOf } from "../shared/bindings.ts";
import { isFunction, nodesIn, textOf } from "../shared/node-walk.ts";
import type { Node } from "../shared/node-walk.ts";

const NO_OUTCOME = /^Promise<(?:void|unknown)>$/u;

const PROMISE = /^Promise</u;

type Identifier = Extract<Node, { type: "Identifier" }>;

function returnedBy(type: ESTree.TSType): Node | null {
  return type.type === "TSFunctionType" ? type.returnType.typeAnnotation : null;
}

function memberType(type: ESTree.TSType, name: string): Node | null {
  if (type.type === "TSTypeReference") {
    return (
      type.typeArguments?.params
        .map((each) => memberType(each, name))
        .find((each) => each !== null) ?? null
    );
  }

  if (type.type !== "TSTypeLiteral") return null;

  for (const member of type.members) {
    if (
      member.type === "TSPropertySignature" &&
      member.key.type === "Identifier" &&
      member.key.name === name &&
      member.typeAnnotation !== null
    ) {
      return returnedBy(member.typeAnnotation.typeAnnotation);
    }
  }

  return null;
}

function parameterReturn(owner: Node, name: string): Node | null {
  if (!isFunction(owner)) return null;

  for (const parameter of owner.params) {
    const type =
      "typeAnnotation" in parameter ? parameter.typeAnnotation?.typeAnnotation : undefined;

    if (type === undefined) continue;

    if (parameter.type === "Identifier" && parameter.name === name) return returnedBy(type);

    if (parameter.type === "ObjectPattern") {
      const found = memberType(type, name);

      if (found !== null) return found;
    }
  }

  return null;
}

function statedReturn(context: Context, callee: Identifier): Node | null {
  const definition = definitionOf(context, callee);

  if (definition === null) return null;

  if (definition.type === "Parameter") return parameterReturn(definition.node, callee.name);

  const { node } = definition;
  const value = node.type === "VariableDeclarator" ? node.init : node;
  const declared =
    value === null
      ? undefined
      : [...nodesIn(value, (inner) => inner === value || !isFunction(inner))].find((each) =>
          isFunction(each),
        );

  return declared === undefined ? null : (declared.returnType?.typeAnnotation ?? null);
}

export const ignoredOutcomeRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Refuse to await a function that says whether it worked and to drop what it says: the caller then reports success after a failed read.",
    },
    messages: {
      ignored:
        "The type of this function says that it answers with an outcome, and this line drops it, so a failure passes as success. Look at the answer and tell the person when it failed, or give the function the type Promise<void>.",
    },
    schema: [],
  },
  createOnce(context) {
    return {
      ExpressionStatement({ expression }) {
        if (expression.type !== "AwaitExpression") return;

        const call = expression.argument;

        if (call.type !== "CallExpression" || call.callee.type !== "Identifier") return;

        const returned = statedReturn(context, call.callee);
        const text = returned === null ? "" : textOf(context, returned);

        if (PROMISE.test(text) && !NO_OUTCOME.test(text)) {
          context.report({ node: expression, messageId: "ignored" });
        }
      },
    };
  },
});
