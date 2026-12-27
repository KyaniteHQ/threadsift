import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree, Scope } from "@oxlint/plugins";

import { nodesIn } from "../shared/node-walk.ts";
import type { Node } from "../shared/node-walk.ts";

const RUNNING = ["busy", "pending", "running", "sending"];

function runningNames(context: Context, element: ESTree.JSXOpeningElement): ReadonlyArray<string> {
  let scope: Scope | null = context.sourceCode.getScope(element);

  while (scope !== null && scope.type !== "module") {
    const { set } = scope;
    const found = RUNNING.filter((name) => set.has(name));

    if (found.length > 0) return found;

    scope = scope.upper;
  }

  return [];
}

function names(node: Node, wanted: ReadonlyArray<string>): boolean {
  return [...nodesIn(node)].some(
    (each) => each.type === "Identifier" && wanted.includes(each.name),
  );
}

function isAlternative(element: Node, running: ReadonlyArray<string>): boolean {
  let child = element;

  for (let at = element.parent; at !== null; at = at.parent) {
    if (at.type === "ConditionalExpression" && child !== at.test) {
      return names(child === at.consequent ? at.alternate : at.consequent, running);
    }

    child = at;
  }

  return false;
}

function hasPress(element: ESTree.JSXOpeningElement): boolean {
  return element.attributes.some(
    (attribute) =>
      attribute.type === "JSXAttribute" &&
      attribute.name.type === "JSXIdentifier" &&
      attribute.name.name === "onClick",
  );
}

export const busyButtonRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Require every button beside a running request to look at the state that says so: a press then changes the form under a request that is already on its way.",
    },
    messages: {
      ignored:
        "A request can be running here, and this button does not look at that state, so a press changes the form under it. Set disabled or aria-disabled from the same state as the other buttons.",
    },
    schema: [],
  },
  createOnce(context) {
    return {
      JSXOpeningElement(element) {
        if (element.name.type !== "JSXIdentifier" || element.name.name !== "button") return;

        const running = runningNames(context, element);

        if (running.length === 0 || !hasPress(element)) return;

        if (!names(element, running) && !isAlternative(element, running)) {
          context.report({ node: element, messageId: "ignored" });
        }
      },
    };
  },
});
