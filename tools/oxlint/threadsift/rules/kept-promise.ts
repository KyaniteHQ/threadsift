import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree } from "@oxlint/plugins";

import { definitionOf } from "../shared/bindings.ts";
import { calledMethod, someWithin } from "../shared/tree.ts";

type Node = ESTree.Node;

function holdsPromise(annotation: Node | null | undefined): boolean {
  return (
    annotation !== null &&
    annotation !== undefined &&
    someWithin(
      annotation,
      (inner) =>
        inner.type === "TSTypeReference" &&
        inner.typeName.type === "Identifier" &&
        inner.typeName.name === "Promise",
    )
  );
}

function isPromiseHolder(context: Context, target: Node): boolean {
  if (target.type !== "Identifier") return false;

  const definition = definitionOf(context, target);
  const declared = definition?.node.type === "VariableDeclarator" ? definition.node.id : null;

  return declared?.type === "Identifier" && holdsPromise(declared.typeAnnotation);
}

function settlesRejection(value: Node): boolean {
  return someWithin(value, (inner) => ["catch", "finally"].includes(calledMethod(inner) ?? ""));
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
    return {
      AssignmentExpression(node) {
        if (node.operator !== "??=" || !isPromiseHolder(context, node.left)) return;

        if (!settlesRejection(node.right)) context.report({ node, messageId: "forever" });
      },
    };
  },
});
