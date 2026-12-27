import { defineRule } from "@oxlint/plugins";
import type { ESTree } from "@oxlint/plugins";

import { functionsAround, memberName, nodesIn } from "../shared/node-walk.ts";
import type { Node } from "../shared/node-walk.ts";
import { isUpdate, setterOf } from "../shared/state-setters.ts";

function ticketIn(test: Node): string | null {
  if (test.type !== "BinaryExpression" || test.operator !== "===") return null;

  for (const side of [test.left, test.right]) {
    if (
      side.type === "MemberExpression" &&
      memberName(side) === "current" &&
      side.object.type === "Identifier"
    ) {
      return side.object.name;
    }
  }

  return null;
}

function ticketAround(call: ESTree.CallExpression): string | null {
  let child: Node = call;

  for (let at: Node | null = call.parent; at !== null; at = at.parent) {
    if (at.type === "IfStatement" && at.consequent === child) {
      const ticket = ticketIn(at.test);

      if (ticket !== null) return ticket;
    }

    child = at;
  }

  return null;
}

function touches(call: ESTree.CallExpression, ticket: string): boolean {
  return functionsAround(call)
    .slice(0, -1)
    .some((owner) =>
      [...nodesIn(owner)].some((node) => node.type === "Identifier" && node.name === ticket),
    );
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
          const ticket = calls.map((call) => ticketAround(call)).find((each) => each !== null);

          if (ticket === undefined) continue;

          for (const node of calls) {
            if (!isUpdate(node.arguments[0]) && !touches(node, ticket)) {
              context.report({ node, messageId: "untouched" });
            }
          }
        }
      },
    };
  },
});
