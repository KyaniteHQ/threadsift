import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree } from "@oxlint/plugins";

import { valueOf } from "../shared/browser-names.ts";
import { bodyNodes, contains, isFunction, nodesIn, ownNodes } from "../shared/node-walk.ts";
import type { FunctionNode, Node } from "../shared/node-walk.ts";
import { setterOf } from "../shared/state-setters.ts";
import { localFunction } from "../shared/web-requests.ts";

const RUNNING =
  /^(?:is|in)?_?(?:busy|checking|deleting|loading|pending|running|saving|sending|submitting|uploading|working)$/iu;

const SHOWS_RUNNING = new Set(["aria-busy", "aria-disabled", "busy", "disabled"]);

function namesRunning(node: Node): boolean {
  return [...nodesIn(node)].some(
    (each) =>
      (each.type === "Identifier" || each.type === "JSXIdentifier") && RUNNING.test(each.name),
  );
}

function attributeOf(element: ESTree.JSXOpeningElement, wanted: string): Node | null {
  for (const attribute of element.attributes) {
    if (
      attribute.type === "JSXAttribute" &&
      attribute.name.type === "JSXIdentifier" &&
      attribute.name.name === wanted &&
      attribute.value?.type === "JSXExpressionContainer"
    ) {
      return attribute.value.expression;
    }
  }

  return null;
}

function showsRunning(context: Context, element: ESTree.JSXOpeningElement): boolean {
  return [...SHOWS_RUNNING].some((name) => {
    const value = attributeOf(element, name);

    return value !== null && (namesRunning(value) || namesRunning(valueOf(context, value)));
  });
}

function groupOf(element: ESTree.JSXElement): ESTree.JSXElement | null {
  let group: ESTree.JSXElement | null = null;

  for (let at: Node = element.parent; !isFunction(at) && at.type !== "Program"; at = at.parent) {
    if (at.type !== "JSXElement") continue;

    group ??= at;

    const { name } = at.openingElement;

    if (name.type === "JSXIdentifier" && name.name === "form") return at;
  }

  return group;
}

function branchAround(element: Node, group: Node): ESTree.ConditionalExpression | null {
  let child = element;

  for (let at = element.parent; at !== null && at !== group; at = at.parent) {
    if (at.type === "ConditionalExpression" && child !== at.test) return at;

    child = at;
  }

  return null;
}

function hasRunningNeighbour(
  context: Context,
  button: ESTree.JSXElement,
  group: ESTree.JSXElement,
): boolean {
  return [...nodesIn(group)].some(
    (node) =>
      node.type === "JSXOpeningElement" &&
      node !== button.openingElement &&
      showsRunning(context, node),
  );
}

function handlerOf(context: Context, press: Node): FunctionNode | null {
  return isFunction(press) ? press : localFunction(context, press);
}

function onlyHides(context: Context, handler: FunctionNode): boolean {
  const calls = bodyNodes(handler).filter((node) => node.type === "CallExpression");

  return (
    calls.length > 0 &&
    calls.every((call) => {
      const [given] = call.type === "CallExpression" ? call.arguments : [];

      return (
        call.type === "CallExpression" &&
        setterOf(context, call.callee)?.kind === "state" &&
        given?.type === "Literal" &&
        (given.value === null || given.value === false)
      );
    })
  );
}

function isShownWhile(element: Node, group: Node): boolean {
  for (let at = element.parent; at !== null && at !== group; at = at.parent) {
    if (at.type === "ConditionalExpression" || at.type === "LogicalExpression") return true;
  }

  return false;
}

function ignoresRunning(context: Context, button: ESTree.JSXElement): boolean {
  const { openingElement } = button;
  const press = attributeOf(openingElement, "onClick");
  const group = groupOf(button);

  if (press === null || group === null || !hasRunningNeighbour(context, button, group)) {
    return false;
  }

  if (openingElement.attributes.some((attribute) => namesRunning(attribute))) return false;

  if (showsRunning(context, openingElement)) return false;

  const branch = branchAround(button, group);

  if (branch !== null) {
    const other = contains(branch.consequent, button) ? branch.alternate : branch.consequent;

    if (namesRunning(branch.test) || ownNodes(other).some((node) => namesRunning(node))) {
      return false;
    }
  }

  const handler = handlerOf(context, press);

  if (handler === null) return true;

  return !namesRunning(handler) && !(isShownWhile(button, group) && onlyHides(context, handler));
}

export const busyButtonRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Require every button beside a control that shows a running request to look at that state too: a press then changes the form under a request that is already on its way.",
    },
    messages: {
      ignored:
        "A control beside this button shows that a request is running, and this button does not look at that state, so a press changes the form under it. Set disabled or aria-disabled from the same state as the other buttons.",
    },
    schema: [],
  },
  createOnce(context) {
    return {
      JSXElement(button) {
        const { name } = button.openingElement;

        if (name.type !== "JSXIdentifier" || name.name !== "button") return;

        if (ignoresRunning(context, button)) {
          context.report({ node: button.openingElement, messageId: "ignored" });
        }
      },
    };
  },
});
