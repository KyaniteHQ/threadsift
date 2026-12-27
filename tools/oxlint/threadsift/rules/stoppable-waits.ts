import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree } from "@oxlint/plugins";

import { definitionOf, importedFrom, isParameter, resolved } from "../shared/bindings.ts";
import {
  calledName,
  childrenOf,
  enclosing,
  FUNCTIONS,
  keyOf,
  namesWithin,
  propertyOf,
  someWithin,
} from "../shared/tree.ts";

type Node = ESTree.Node;

const HOLDERS: ReadonlySet<string> = new Set([...FUNCTIONS, "Program"]);

const CLASSES: ReadonlySet<string> = new Set(["ClassBody"]);

const TIMER_PROMISES: ReadonlySet<string> = new Set(["node:timers/promises"]);

function isOptionalSignal(node: Node): boolean {
  return (
    "optional" in node &&
    node.optional === true &&
    "typeAnnotation" in node &&
    node.typeAnnotation !== null &&
    node.typeAnnotation !== undefined &&
    namesWithin(node.typeAnnotation, "AbortSignal")
  );
}

function abortsLater(context: Context, call: ESTree.CallExpression): boolean {
  const [callback] = call.arguments;

  return (
    calledName(call) === "setTimeout" &&
    callback !== undefined &&
    someWithin(resolved(context, callback), (inner) => propertyOf(inner) === "abort")
  );
}

function isController(node: Node | null): boolean {
  return (
    node?.type === "NewExpression" &&
    node.callee.type === "Identifier" &&
    node.callee.name === "AbortController"
  );
}

function usesOf(scope: Node, matches: (node: Node) => boolean): Array<Node> {
  return childrenOf(scope).flatMap((child) => (matches(child) ? [child] : usesOf(child, matches)));
}

function onlyListened(uses: ReadonlyArray<Node>): boolean {
  return (
    uses.some(({ parent }) => parent !== null && propertyOf(parent) === "signal") &&
    uses.every(({ parent }) => parent !== null && propertyOf(parent) === "signal")
  );
}

function isNeverAborted(node: ESTree.VariableDeclarator): boolean {
  const { id } = node;

  if (id.type === "ObjectPattern") return !id.properties.some((each) => keyOf(each) === "abort");

  const scope = enclosing(node, HOLDERS);

  return (
    id.type === "Identifier" &&
    scope !== null &&
    onlyListened(
      usesOf(scope, (each) => each.type === "Identifier" && each.name === id.name).filter(
        (use) => use.parent !== node,
      ),
    )
  );
}

function isFieldNeverAborted(field: Node): boolean {
  const body = enclosing(field, CLASSES);
  const name = keyOf(field);

  return (
    body !== null &&
    onlyListened(
      usesOf(
        body,
        (each) =>
          each.type === "MemberExpression" &&
          each.object.type === "ThisExpression" &&
          propertyOf(each) === name,
      ),
    )
  );
}

function isExecutor(node: Node | null): boolean {
  return (
    node?.parent?.type === "NewExpression" &&
    node.parent.callee.type === "Identifier" &&
    node.parent.callee.name === "Promise"
  );
}

function onlySettles(context: Context, callback: Node): boolean {
  if (isParameter(context, callback)) return true;

  return (
    FUNCTIONS.has(callback.type) &&
    !someWithin(callback, ({ type }) => type === "AwaitExpression" || type === "ThrowStatement")
  );
}

function isPlainPause(context: Context, call: ESTree.CallExpression): boolean {
  if (importedFrom(context, call.callee, TIMER_PROMISES) === "setTimeout") {
    const options = call.arguments[2];

    return options === undefined || !namesWithin(resolved(context, options), "signal");
  }

  const executor = enclosing(call, FUNCTIONS);
  const [callback] = call.arguments;

  return (
    calledName(call) === "setTimeout" &&
    callback !== undefined &&
    executor !== null &&
    isExecutor(executor) &&
    onlySettles(context, resolved(context, callback)) &&
    !namesWithin(executor, "clearTimeout")
  );
}

function isSignal(node: Node): boolean {
  if (node.type !== "Identifier") return false;

  return (
    /signal$/iu.test(node.name) ||
    (node.typeAnnotation !== null &&
      node.typeAnnotation !== undefined &&
      namesWithin(node.typeAnnotation, "AbortSignal"))
  );
}

function hasSignal(node: Node): boolean {
  for (
    let scope = enclosing(node, FUNCTIONS);
    scope !== null;
    scope = enclosing(scope, FUNCTIONS)
  ) {
    if ("params" in scope && scope.params.some((each) => someWithin(each, isSignal))) return true;
  }

  return false;
}

function isNothing(node: Node | undefined): boolean {
  return (
    node === undefined ||
    (node.type === "Literal" && node.value === null) ||
    (node.type === "Identifier" && node.name === "undefined")
  );
}

function isPause(context: Context, callee: Node): boolean {
  if (callee.type !== "Identifier") return false;

  const { node, parent } = definitionOf(context, callee) ?? { node: null, parent: null };

  return (
    parent?.type === "ImportDeclaration" &&
    parent.source.value.startsWith(".") &&
    node?.type === "ImportSpecifier" &&
    node.imported.type === "Identifier" &&
    node.imported.name === "pause"
  );
}

export const stoppableWaitsRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description: "Require every wait to end when its caller stops waiting.",
    },
    messages: {
      never:
        "Nothing can abort this signal, so the call has no deadline. Take the caller's signal, or pass AbortSignal.timeout(...).",
      blocked:
        "One timer also counts the time the thread was blocked, so an answer that has arrived is dropped as late. Use startDeadline (src/core/contract/deadline.ts).",
      forgotten:
        "A caller that forgets an optional signal compiles, and its wait then outlives the request. Take signal: AbortSignal | null, so that every caller decides.",
      dropped:
        "The caller hands this function a signal, and this wait does not get it, so it goes on after the caller has stopped waiting. Pass the signal on.",
      pause:
        "This pause goes on after the caller has stopped waiting. Call pause(milliseconds, signal) (src/core/contract/pause.ts).",
    },
  },
  createOnce(context) {
    const checkOptional = (node: Node) => {
      if (isOptionalSignal(node)) context.report({ node, messageId: "forgotten" });
    };

    return {
      Identifier: checkOptional,
      TSPropertySignature: checkOptional,
      PropertyDefinition(node) {
        checkOptional(node);

        if (isController(node.value) && isFieldNeverAborted(node)) {
          context.report({ node, messageId: "never" });
        }
      },
      MemberExpression(node) {
        if (propertyOf(node) === "signal" && isController(node.object)) {
          context.report({ node, messageId: "never" });
        }
      },
      VariableDeclarator(node) {
        if (isController(node.init) && isNeverAborted(node)) {
          context.report({ node, messageId: "never" });
        }
      },
      CallExpression(call) {
        if (abortsLater(context, call)) context.report({ node: call, messageId: "blocked" });

        if (isPlainPause(context, call)) context.report({ node: call, messageId: "pause" });

        if (isPause(context, call.callee) && isNothing(call.arguments[1]) && hasSignal(call)) {
          context.report({ node: call, messageId: "dropped" });
        }
      },
      Property(property) {
        if (
          keyOf(property) === "signal" &&
          isNothing(property.value) &&
          property.parent.type === "ObjectExpression" &&
          hasSignal(property)
        ) {
          context.report({ node: property, messageId: "dropped" });
        }
      },
    };
  },
});
