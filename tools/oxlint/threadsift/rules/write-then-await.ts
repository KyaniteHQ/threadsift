import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree } from "@oxlint/plugins";

import { calledAs, definitionOf, originalName } from "../shared/bindings.ts";
import {
  calledName,
  functionAround,
  functionsAround,
  isFunction,
  leaves,
  typeNodes,
} from "../shared/node-walk.ts";
import type { FunctionNode, Node } from "../shared/node-walk.ts";
import { requestIn, requestOf, settledCall } from "../shared/web-requests.ts";
import type { Request } from "../shared/web-requests.ts";

interface Step {
  readonly node: ESTree.AwaitExpression;
  readonly kind: Request | "given";
}

const ACTION = "Task";

const ANSWER = "Outcome";

const ACTION_STARTERS = new Set(["run", "start"]);

function failureScope(node: Node, owner: FunctionNode): Node {
  let child = node;

  for (let at = node.parent; at !== null && child !== owner; at = at.parent) {
    if (at.type === "TryStatement" && at.handler !== null && at.block === child) return at;

    if (at.type === "CatchClause") return at;

    child = at;
  }

  return owner;
}

function pathUp(node: Node): Array<Node> {
  const path = [node];

  for (let at = node.parent; at !== null; at = at.parent) path.push(at);

  return path;
}

function neverReaches(first: Node, second: Node): boolean {
  const above = new Set(pathUp(second));
  let child = first;

  for (const at of pathUp(first).slice(1)) {
    if (above.has(at)) {
      return at.type === "IfStatement" &&
        child !== at.test &&
        !above.has(at.test) &&
        !above.has(child)
        ? at.alternate !== null && above.has(at.alternate)
        : at.type === "ConditionalExpression" && child !== at.test;
    }

    if (leaves(at) || at.type === "ConditionalExpression") return true;

    child = at;
  }

  return false;
}

function namesType(context: Context, type: Node | null | undefined, wanted: string): boolean {
  return (
    type !== null &&
    type !== undefined &&
    [...typeNodes(type)].some(
      (node) => node.type === "Identifier" && originalName(context, node) === wanted,
    )
  );
}

function isAction(context: Context, owner: FunctionNode): boolean {
  if (namesType(context, owner.returnType, ANSWER)) return true;

  const { parent } = owner;

  if (parent?.type === "CallExpression" && ACTION_STARTERS.has(calledAs(context, parent))) {
    return true;
  }

  return [owner, ...functionsAround(owner)].some((each) => {
    if (each !== owner && namesType(context, each.returnType, ACTION)) return true;

    const holder = each.parent;

    if (holder?.type === "VariableDeclarator" && holder.id.type === "Identifier") {
      return namesType(context, holder.id.typeAnnotation, ACTION);
    }

    return holder?.type === "CallExpression" && namesType(context, holder.typeArguments, ACTION);
  });
}

function stepOf(context: Context, node: ESTree.AwaitExpression): Step | null {
  const { call, caught } = settledCall(node.argument);

  if (call === null || caught) return null;

  const given =
    call.callee.type === "Identifier" && definitionOf(context, call.callee)?.type === "Parameter";
  const kind = given ? "given" : requestOf(context, call);

  return kind === null ? null : { node, kind };
}

export const writeThenAwaitRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Refuse a second awaited call in the same failure scope after a write in a settings action: when the second call fails, the screen reports that the write failed, although it worked.",
    },
    messages: {
      second:
        "When this call fails, the action reports the failure text of the write before it, although that write has worked. Put this call in its own try, or give it a catch, and answer with a text that says what worked.",
    },
    schema: [],
  },
  createOnce(context) {
    const steps = new Map<Node, Array<Step>>();

    return {
      before() {
        steps.clear();
      },
      AwaitExpression(node) {
        const owner = functionAround(node);
        const step = stepOf(context, node);

        if (owner === null || step === null) return;

        const scope = failureScope(node, owner);

        if (scope.type !== "TryStatement" && !isAction(context, owner)) return;

        steps.set(scope, [...(steps.get(scope) ?? []), step]);
      },
      CallExpression(call) {
        const owner = functionAround(call);
        const [next] = call.arguments;

        if (
          calledName(call) === "then" &&
          call.callee.type === "MemberExpression" &&
          next !== undefined &&
          isFunction(next) &&
          owner !== null &&
          isAction(context, owner) &&
          requestIn(context, call.callee.object, "write") !== null &&
          requestIn(context, next, "read") !== null
        ) {
          context.report({ node: next, messageId: "second" });
        }
      },
      "Program:exit"() {
        for (const inScope of steps.values()) {
          const second = inScope.find(
            (step, index) =>
              step.kind !== "write" &&
              inScope
                .slice(0, index)
                .some(
                  (earlier) => earlier.kind !== "read" && !neverReaches(earlier.node, step.node),
                ),
          );

          if (second !== undefined) context.report({ node: second.node, messageId: "second" });
        }
      },
    };
  },
});
