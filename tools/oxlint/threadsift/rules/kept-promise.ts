import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree } from "@oxlint/plugins";

import { definitionOf, functionOf, isPromise, resolved } from "../shared/bindings.ts";
import {
  calledMethod,
  calledName,
  enclosing,
  FUNCTIONS,
  keyOf,
  propertyOf,
  someWithin,
} from "../shared/tree.ts";

type Node = ESTree.Node;

const CLASSES: ReadonlySet<string> = new Set(["ClassBody"]);

const REMOVALS: ReadonlySet<string | null> = new Set(["clear", "delete"]);

const FORGETS = /clear|delete|drop|evict|forget|remove|reset/iu;

const MAX_CALLS = 2;

function aliasOf(context: Context, name: string): Node | null {
  for (const statement of context.sourceCode.ast.body) {
    const declared = "declaration" in statement ? statement.declaration : statement;

    if (declared?.type === "TSTypeAliasDeclaration" && declared.id.name === name) {
      return declared.typeAnnotation;
    }
  }

  return null;
}

function namesPromise(context: Context, node: Node | null | undefined, depth = 0): boolean {
  if (node === null || node === undefined || depth > MAX_CALLS) return false;

  return someWithin(node, (inner) => {
    if (inner.type !== "TSTypeReference" || inner.typeName.type !== "Identifier") return false;

    const { name } = inner.typeName;

    return (
      name === "Promise" ||
      name === "PromiseLike" ||
      namesPromise(context, aliasOf(context, name), depth + 1)
    );
  });
}

function isFunctionType(node: Node | null | undefined): boolean {
  return (
    node !== null && node !== undefined && someWithin(node, ({ type }) => type === "TSFunctionType")
  );
}

function fieldOf(target: Node): Node | null {
  const body = enclosing(target, CLASSES);

  return body?.type === "ClassBody"
    ? (body.body.find((member) => keyOf(member) === propertyOf(target)) ?? null)
    : null;
}

function holderOf(context: Context, target: Node): Node | null {
  if (target.type === "MemberExpression") {
    return target.object.type === "ThisExpression"
      ? fieldOf(target)
      : holderOf(context, target.object);
  }

  if (target.type !== "Identifier") return null;

  const definition = definitionOf(context, target);

  return definition?.node.type === "VariableDeclarator" ? definition.node : null;
}

function holdsPromises(context: Context, holder: Node): boolean {
  const [type, value] =
    holder.type === "PropertyDefinition"
      ? [holder.typeAnnotation, holder.value]
      : holder.type === "VariableDeclarator" && holder.id.type === "Identifier"
        ? [holder.id.typeAnnotation, holder.init]
        : [null, null];

  return (
    (namesPromise(context, type) && !isFunctionType(type)) ||
    (value?.type === "NewExpression" && namesPromise(context, value.typeArguments)) ||
    (value?.type === "TSAsExpression" && namesPromise(context, value.typeAnnotation))
  );
}

function evicts(context: Context, node: Node, holder: Node, calls = 0): boolean {
  return someWithin(node, (inner) => {
    if (inner.type === "AssignmentExpression") return holderOf(context, inner.left) === holder;

    if (inner.type === "UnaryExpression" && inner.operator === "delete") {
      return holderOf(context, inner.argument) === holder;
    }

    if (inner.type !== "CallExpression") return false;

    if (REMOVALS.has(calledMethod(inner)) && inner.callee.type === "MemberExpression") {
      return holderOf(context, inner.callee.object) === holder;
    }

    return calls < MAX_CALLS && forgets(context, inner.callee, holder, calls + 1);
  });
}

function forgets(context: Context, handler: Node, holder: Node, calls = 0): boolean {
  const known = functionOf(context, handler);

  if (known !== null) return evicts(context, known, holder, calls);

  const name = handler.type === "Identifier" ? handler.name : propertyOf(handler);

  return name !== null && FORGETS.test(name);
}

function forgetsOnFailure(context: Context, node: Node, holder: Node): boolean {
  if (node.type === "CatchClause") return evicts(context, node.body, holder);

  const method = calledMethod(node);

  if (node.type !== "CallExpression" || method === null) return false;

  const [first, second] = node.arguments;
  const handler = method === "then" ? second : ["catch", "finally"].includes(method) ? first : null;

  return handler !== null && handler !== undefined && forgets(context, handler, holder);
}

function isReset(value: Node): boolean {
  return (
    (value.type === "Literal" && value.value === null) ||
    (value.type === "Identifier" && value.name === "undefined") ||
    (value.type === "UnaryExpression" && value.operator === "void")
  );
}

export const keptPromiseRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Require a promise that is kept for later calls to leave its place when it rejects.",
    },
    messages: {
      forever:
        "This keeps the promise also after it rejects, so one failure answers every later call until a restart. Keep it through keptUntilRejected (src/core/kernel/kept-promise.ts), or take it out of its place in a catch.",
    },
  },
  createOnce(context) {
    const check = (node: Node, target: Node, value: Node) => {
      const holder = holderOf(context, target);

      if (holder === null || isReset(value) || value.type === "AwaitExpression") return;

      if (enclosing(holder, FUNCTIONS) === enclosing(node, FUNCTIONS)) return;

      if (!holdsPromises(context, holder) && !isPromise(context, resolved(context, value))) return;

      const kept = resolved(context, value);
      const scope = enclosing(node, FUNCTIONS);

      const isForgotten = [kept, ...(scope === null ? [] : [scope])].some((place) =>
        someWithin(place, (inner) => forgetsOnFailure(context, inner, holder)),
      );

      if (!isForgotten) context.report({ node, messageId: "forever" });
    };

    return {
      AssignmentExpression(node) {
        check(node, node.left, node.right);
      },
      CallExpression(call) {
        const [, value] = call.arguments;

        if (calledName(call) !== "set" || value === undefined) return;

        if (call.callee.type === "MemberExpression") check(call, call.callee.object, value);
      },
    };
  },
});
