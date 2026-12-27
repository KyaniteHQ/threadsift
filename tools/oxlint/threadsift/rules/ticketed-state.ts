import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree } from "@oxlint/plugins";

import { definitionOf } from "../shared/bindings.ts";
import { valueOf } from "../shared/browser-names.ts";
import {
  calledName,
  functionsAround,
  isBefore,
  leaves,
  memberName,
  nodesIn,
  ownNodes,
} from "../shared/node-walk.ts";
import type { Node } from "../shared/node-walk.ts";
import { isUpdate, setterOf } from "../shared/state-setters.ts";
import { localFunction } from "../shared/web-requests.ts";

function ticketName(context: Context, node: Node): string | null {
  if (node.type !== "Identifier") return null;

  const holder = definitionOf(context, node)?.node;
  const isState = holder?.type === "VariableDeclarator" && holder.id.type === "ArrayPattern";

  return isState ? null : node.name;
}

function localCallback(context: Context, callee: Node): Node | null {
  const called = localFunction(context, callee);

  if (called !== null) return called;

  const source = valueOf(context, callee);

  return source.type === "CallExpression" && calledName(source) === "useCallback" ? source : null;
}

function ticketOfSignal(context: Context, signal: Node): string | null {
  const source = valueOf(context, signal);

  if (source.type !== "CallExpression" || source.callee.type !== "MemberExpression") return null;

  return /^(?:current|take)$/u.test(calledName(source) ?? "")
    ? ticketName(context, source.callee.object)
    : null;
}

function ticketIn(context: Context, test: Node): string | null {
  for (const node of ownNodes(test)) {
    if (node.type === "MemberExpression" && memberName(node) === "aborted") {
      const ticket = ticketOfSignal(context, node.object);

      if (ticket !== null) return ticket;
    }

    if (
      node.type !== "BinaryExpression" ||
      !/^[!=]==$/u.test(node.operator) ||
      node.right.type === "Literal"
    ) {
      continue;
    }

    for (const side of [node.left, node.right]) {
      if (side.type === "MemberExpression" && memberName(side) === "current") {
        const ticket = ticketName(context, side.object);

        if (ticket !== null) return ticket;
      }
    }
  }

  return null;
}

function ticketAround(context: Context, call: ESTree.CallExpression): string | null {
  let child: Node = call;

  for (let at: Node | null = call.parent; at !== null; at = at.parent) {
    const tests =
      at.type === "IfStatement" && at.consequent === child
        ? [at.test]
        : at.type === "BlockStatement"
          ? at.body.flatMap((each) =>
              each.type === "IfStatement" && isBefore(each, call) && leaves(each.consequent)
                ? [each.test]
                : [],
            )
          : [];

    for (const test of tests) {
      const ticket = ticketIn(context, test);

      if (ticket !== null) return ticket;
    }

    child = at;
  }

  return null;
}

function touches(context: Context, call: ESTree.CallExpression, ticket: string): boolean {
  return functionsAround(call)
    .slice(0, -1)
    .some((owner) =>
      [...nodesIn(owner)].some((node) => {
        if (node.type === "Identifier") return node.name === ticket;

        const called = node.type === "CallExpression" ? localCallback(context, node.callee) : null;

        return (
          called !== null &&
          [...nodesIn(called)].some((each) => each.type === "Identifier" && each.name === ticket)
        );
      }),
    );
}

function isUpdater(context: Context, value: Node | undefined): boolean {
  if (value === undefined) return false;

  return isUpdate(value) || (localFunction(context, value)?.params.length ?? 0) > 0;
}

export const ticketedStateRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Require every change of a state whose answers carry a ticket to replace the ticket too: an answer on its way otherwise puts the old value back.",
    },
    messages: {
      untouched:
        "An answer sets this state only while its ticket is the newest one, and this change leaves the ticket as it is, so an answer that is still on its way puts the old value back. Take a new ticket here, or abort the running request.",
    },
    schema: [],
  },
  createOnce(context) {
    return {
      Program(program) {
        const states = new Map<Node, Array<ESTree.CallExpression>>();

        for (const node of nodesIn(program)) {
          if (node.type !== "CallExpression") continue;

          const setter = setterOf(context, node.callee);

          if (setter?.kind === "state") {
            states.set(setter.owner, [...(states.get(setter.owner) ?? []), node]);
          }
        }

        for (const calls of states.values()) {
          const ticket = calls
            .map((call) => ticketAround(context, call))
            .find((each) => each !== null);

          if (ticket === undefined) continue;

          for (const node of calls) {
            if (!isUpdater(context, node.arguments[0]) && !touches(context, node, ticket)) {
              context.report({ node, messageId: "untouched" });
            }
          }
        }
      },
    };
  },
});
