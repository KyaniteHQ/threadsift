import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree } from "@oxlint/plugins";

import { definitionOf } from "../shared/bindings.ts";
import {
  calledName,
  isBefore,
  isFunction,
  memberName,
  nodesIn,
  textOf,
} from "../shared/node-walk.ts";
import type { Node } from "../shared/node-walk.ts";

const NO_OUTCOME = /^Promise<(?:void|unknown|undefined)>$/u;

const PROMISE = /^Promise</u;

const TYPE_DEPTH = 4;

type Type = ESTree.TSType;

function declaredType(context: Context, name: string): Node | null {
  for (const statement of context.sourceCode.ast.body) {
    const declared =
      statement.type === "ExportNamedDeclaration" ? statement.declaration : statement;

    if (
      (declared?.type === "TSTypeAliasDeclaration" ||
        declared?.type === "TSInterfaceDeclaration") &&
      declared.id.name === name
    ) {
      return declared.type === "TSTypeAliasDeclaration" ? declared.typeAnnotation : declared.body;
    }
  }

  return null;
}

function shapesOf(context: Context, type: Node, depth = 0): ReadonlyArray<Node> {
  if (depth > TYPE_DEPTH) return [];

  if (type.type === "TSIntersectionType") {
    return type.types.flatMap((each) => shapesOf(context, each, depth + 1));
  }

  if (type.type !== "TSTypeReference") return [type];

  const named =
    type.typeName.type === "Identifier" ? declaredType(context, type.typeName.name) : null;

  return [...(type.typeArguments?.params ?? []), ...(named === null ? [] : [named])].flatMap(
    (each) => shapesOf(context, each, depth + 1),
  );
}

function returnedBy(context: Context, type: Type): Node | null {
  for (const shape of shapesOf(context, type)) {
    if (shape.type === "TSFunctionType") return shape.returnType.typeAnnotation;
  }

  return null;
}

function returnedByMember(context: Context, type: Type, name: string): Node | null {
  for (const shape of shapesOf(context, type)) {
    const members =
      shape.type === "TSTypeLiteral"
        ? shape.members
        : shape.type === "TSInterfaceBody"
          ? shape.body
          : [];

    for (const member of members) {
      if (!("key" in member) || member.key.type !== "Identifier" || member.key.name !== name) {
        continue;
      }

      if (member.type === "TSMethodSignature") return member.returnType?.typeAnnotation ?? null;

      if (member.type === "TSPropertySignature" && member.typeAnnotation !== null) {
        return returnedBy(context, member.typeAnnotation.typeAnnotation);
      }
    }
  }

  return null;
}

function annotationOf(pattern: Node): Type | null {
  return "typeAnnotation" in pattern && pattern.typeAnnotation?.type === "TSTypeAnnotation"
    ? pattern.typeAnnotation.typeAnnotation
    : null;
}

function patternsOf(owner: Node): ReadonlyArray<Node> {
  if (isFunction(owner)) return owner.params;

  return owner.type === "VariableDeclarator" ? [owner.id] : [];
}

function typeOf(context: Context, identifier: Extract<Node, { type: "Identifier" }>): Type | null {
  const definition = definitionOf(context, identifier);

  for (const pattern of definition === null ? [] : patternsOf(definition.node)) {
    if (pattern.type === "Identifier" && pattern.name === identifier.name) {
      return annotationOf(pattern);
    }
  }

  return null;
}

function returnedByPart(
  context: Context,
  callee: Extract<Node, { type: "Identifier" }>,
): Node | null {
  const definition = definitionOf(context, callee);

  for (const pattern of definition === null ? [] : patternsOf(definition.node)) {
    if (pattern.type !== "ObjectPattern") continue;

    const type = annotationOf(pattern);
    const found = type === null ? null : returnedByMember(context, type, callee.name);

    if (found !== null) return found;
  }

  return null;
}

function returnedByFunction(
  context: Context,
  callee: Extract<Node, { type: "Identifier" }>,
): Node | null {
  const definition = definitionOf(context, callee);

  if (definition === null || definition.type === "Parameter") return null;

  const { node } = definition;
  const value =
    node.type === "VariableDeclarator" && node.id.type === "Identifier" ? node.init : node;

  if (value === null || (node.type === "VariableDeclarator" && value === node)) return null;

  const declared = [...nodesIn(value, (inner) => inner === value || !isFunction(inner))].find(
    (each) => isFunction(each),
  );

  return declared?.returnType?.typeAnnotation ?? null;
}

function statedReturn(context: Context, callee: Node): Node | null {
  if (callee.type === "MemberExpression" && callee.object.type === "Identifier") {
    const type = typeOf(context, callee.object);
    const name = memberName(callee);

    return type === null || name === null ? null : returnedByMember(context, type, name);
  }

  if (callee.type !== "Identifier") return null;

  const type = typeOf(context, callee);

  return type === null
    ? (returnedByPart(context, callee) ?? returnedByFunction(context, callee))
    : returnedBy(context, type);
}

function droppedCall(expression: Node): ESTree.CallExpression | null {
  if (expression.type === "AwaitExpression" || expression.type === "UnaryExpression") {
    return droppedCall(expression.argument);
  }

  if (expression.type !== "CallExpression") return null;

  const { callee } = expression;

  if (callee.type !== "MemberExpression") return expression;

  const name = calledName(expression);

  if (name === "catch" || name === "finally") return droppedCall(callee.object);

  if (name !== "then") return expression;

  const [next] = expression.arguments;

  return next !== undefined && isFunction(next) && next.params.length === 0
    ? droppedCall(callee.object)
    : null;
}

const TELLS_FAILURE = /fail|error|refus/iu;

function endsAsFailure(context: Context, statement: Node): boolean {
  const { parent } = statement;

  if (parent?.type !== "BlockStatement") return false;

  const next = parent.body.find((each) => isBefore(statement, each));

  return (
    next?.type === "ReturnStatement" &&
    next.argument !== null &&
    TELLS_FAILURE.test(textOf(context, next.argument))
  );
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
      ExpressionStatement(statement) {
        const { expression } = statement;
        const call = droppedCall(expression);
        const returned = call === null ? null : statedReturn(context, call.callee);
        const text = returned === null ? "" : textOf(context, returned);

        if (PROMISE.test(text) && !NO_OUTCOME.test(text) && !endsAsFailure(context, statement)) {
          context.report({ node: expression, messageId: "ignored" });
        }
      },
    };
  },
});
