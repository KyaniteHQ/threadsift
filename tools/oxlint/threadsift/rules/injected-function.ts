import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree } from "@oxlint/plugins";

import { definitionOf } from "../shared/bindings.ts";
import {
  calledMember,
  calledName,
  isFunction,
  moduleFunctions,
  nodesIn,
} from "../shared/tree-walk.ts";
import type { FunctionNode } from "../shared/tree-walk.ts";

type Node = ESTree.Node;

function injectedBy(call: ESTree.CallExpression): Node | null {
  const [injection] = call.arguments;

  if (calledMember(call) !== "executeScript" || injection?.type !== "ObjectExpression") return null;

  for (const property of injection.properties) {
    if (
      property.type === "Property" &&
      property.key.type === "Identifier" &&
      property.key.name === "func"
    ) {
      return property.value;
    }
  }

  return null;
}

function injectedFunction(call: ESTree.CallExpression, program: ESTree.Program) {
  const injected = injectedBy(call);

  if (injected === null || isFunction(injected)) return injected;

  return injected.type === "Identifier" ? moduleFunctions(program).get(injected.name) : null;
}

function isReference(node: Node): node is ESTree.IdentifierReference {
  if (node.type !== "Identifier") return false;

  const { parent } = node;

  return !(
    (parent?.type === "MemberExpression" && parent.property === node && !parent.computed) ||
    (parent?.type === "Property" && parent.key === node && !parent.shorthand) ||
    parent?.type.startsWith("TS")
  );
}

function comesFromModule(context: Context, name: ESTree.IdentifierReference, fn: FunctionNode) {
  const definition = definitionOf(context, name);

  if (definition === null) return false;

  const [start] = definition.name.range;

  return start < fn.range[0] || start > fn.range[1];
}

function handsOverCallbacks(node: Node): node is ESTree.NewExpression {
  return (
    node.type === "NewExpression" &&
    !(node.callee.type === "Identifier" && node.callee.name === "Promise") &&
    node.arguments.some(
      (argument) =>
        argument.type === "ObjectExpression" && nodesIn(argument).some((each) => isFunction(each)),
    )
  );
}

function signalOf(call: ESTree.CallExpression): Node | null {
  const [, options] = call.arguments;

  if (options?.type !== "ObjectExpression") return null;

  for (const property of options.properties) {
    if (
      property.type === "Property" &&
      property.key.type === "Identifier" &&
      property.key.name === "signal"
    ) {
      return property.value;
    }
  }

  return null;
}

function madeAs(context: Context, value: Node | null): Node | null {
  if (value === null || !isReference(value)) return value;

  const made = definitionOf(context, value)?.node;

  return made?.type === "VariableDeclarator" && made.init !== null
    ? madeAs(context, made.init)
    : value;
}

function runsToItsDeadline(context: Context, node: Node): node is ESTree.CallExpression {
  if (node.type !== "CallExpression" || calledName(node) !== "fetch") return false;

  const signal = madeAs(context, signalOf(node));

  return (
    signal === null || (signal.type === "CallExpression" && calledMember(signal) === "timeout")
  );
}

export const injectedFunctionRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Keep a function that executeScript sends into a tab runnable there: the browser sends its text alone, and Firefox separates the objects of the page from the Extension's.",
    },
    messages: {
      outer:
        "The browser sends this function into the tab as text, without the module around it, so {{name}} does not exist there. Pass the value through args.",
      callbacks:
        "Firefox refuses the page access to callbacks inside an object that a content script makes (Permission denied to access property), so this fails in Firefox only. Read or loop by hand, as readInTab does with getReader().",
      unstoppable:
        "This request runs in the tab until its own deadline, also after the worker has called the work off, because no signal reaches into a tab. Join the deadline with a signal that an event from the worker aborts: AbortSignal.any([AbortSignal.timeout(...), cancelled.signal]).",
    },
  },
  createOnce(context) {
    return {
      CallExpression(call) {
        const fn = injectedFunction(call, context.sourceCode.ast);

        if (fn === null || fn === undefined) return;

        for (const node of nodesIn(fn)) {
          if (runsToItsDeadline(context, node)) context.report({ node, messageId: "unstoppable" });

          if (handsOverCallbacks(node)) context.report({ node, messageId: "callbacks" });

          if (isReference(node) && comesFromModule(context, node, fn)) {
            context.report({ node, messageId: "outer", data: { name: node.name } });
          }
        }
      },
    };
  },
});
