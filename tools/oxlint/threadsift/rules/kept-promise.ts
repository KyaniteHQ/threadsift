import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree } from "@oxlint/plugins";

import { definitionOf, resolved } from "../shared/bindings.ts";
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

const SETTLERS: ReadonlySet<string | null> = new Set(["catch", "finally"]);

function namesPromise(node: Node | null | undefined): boolean {
  return (
    node !== null &&
    node !== undefined &&
    someWithin(
      node,
      (inner) =>
        inner.type === "TSTypeReference" &&
        inner.typeName.type === "Identifier" &&
        inner.typeName.name === "Promise",
    )
  );
}

function fieldOf(target: Node): Node | null {
  if (target.type !== "MemberExpression" || target.object.type !== "ThisExpression") return null;

  const body = enclosing(target, CLASSES);

  return body?.type === "ClassBody"
    ? (body.body.find((member) => keyOf(member) === propertyOf(target)) ?? null)
    : null;
}

function holderOf(context: Context, target: Node): Node | null {
  if (target.type !== "Identifier") return fieldOf(target);

  const definition = definitionOf(context, target);

  return definition?.node.type === "VariableDeclarator" ? definition.node : null;
}

function isFunctionType(node: Node | null | undefined): boolean {
  return (
    node !== null && node !== undefined && someWithin(node, ({ type }) => type === "TSFunctionType")
  );
}

function holdsPromises(holder: Node | null): boolean {
  if (holder?.type === "PropertyDefinition") {
    return (
      (namesPromise(holder.typeAnnotation) && !isFunctionType(holder.typeAnnotation)) ||
      (holder.value?.type === "NewExpression" && namesPromise(holder.value.typeArguments))
    );
  }

  if (holder?.type !== "VariableDeclarator" || holder.id.type !== "Identifier") return false;

  const { typeAnnotation } = holder.id;

  return (
    (namesPromise(typeAnnotation) && !isFunctionType(typeAnnotation)) ||
    (holder.init?.type === "NewExpression" && namesPromise(holder.init.typeArguments))
  );
}

function outlivesCall(holder: Node | null, use: Node): boolean {
  if (holder === null) return false;

  return enclosing(holder, FUNCTIONS) !== enclosing(use, FUNCTIONS);
}

function seesRejection(call: Node): boolean {
  if (call.type !== "CallExpression") return false;

  const method = calledMethod(call);

  return SETTLERS.has(method) || (method === "then" && call.arguments.length > 1);
}

function settles(context: Context, value: Node, scope: Node | null): boolean {
  if (someWithin(value, seesRejection)) return true;

  const made = resolved(context, value);

  if (made !== value) {
    if (someWithin(made, seesRejection)) return true;

    const name = value.type === "Identifier" ? value.name : null;

    return (
      scope !== null &&
      someWithin(
        scope,
        (inner) =>
          inner.type === "CallExpression" &&
          seesRejection(inner) &&
          inner.callee.type === "MemberExpression" &&
          inner.callee.object.type === "Identifier" &&
          inner.callee.object.name === name,
      )
    );
  }

  return false;
}

function startsPromise(value: Node): boolean {
  return (
    value.type === "CallExpression" || (value.type === "Identifier" && value.name !== "undefined")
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
        "This keeps the promise also after it rejects, so one failure answers every later call until a restart. Keep it through keptUntilRejected (src/core/kernel/kept-promise.ts).",
    },
  },
  createOnce(context) {
    const check = (node: Node, target: Node, value: Node) => {
      const holder = holderOf(context, target);

      if (!holdsPromises(holder) || !outlivesCall(holder, node) || !startsPromise(value)) return;

      if (!settles(context, value, enclosing(node, FUNCTIONS))) {
        context.report({ node, messageId: "forever" });
      }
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
