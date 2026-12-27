import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree } from "@oxlint/plugins";

import { definitionOf } from "../shared/bindings.ts";
import {
  calledMethod,
  enclosing,
  FUNCTIONS,
  namesWithin,
  propertyOf,
  someWithin,
} from "../shared/tree.ts";

type Node = ESTree.Node;

const SERVER_MAKERS: ReadonlySet<string> = new Set([
  "serve",
  "createServer",
  "createAdaptorServer",
]);

const SERVER_MODULES: ReadonlySet<string> = new Set([
  "@hono/node-server",
  "node:http",
  "node:https",
]);

const TIMERS: ReadonlySet<string | null> = new Set(["setTimeout", "timeout"]);

function keyOf({ key }: Extract<Node, { type: "Property" }>): string | null {
  return key.type === "Identifier" ? key.name : null;
}

const CALL: ReadonlySet<string> = new Set(["CallExpression"]);

function setsKey(context: Context, node: Node | undefined, key: string): boolean {
  if (node === undefined) return false;

  return someWithin(node, (inner) => {
    if (inner.type === "Property") return keyOf(inner) === key;

    if (inner.type !== "Identifier") return false;

    const definition = definitionOf(context, inner);

    return (
      definition?.node.type === "VariableDeclarator" &&
      definition.node.init?.type === "ObjectExpression" &&
      definition.node.init !== node &&
      setsKey(context, definition.node.init, key)
    );
  });
}

function madeByServerModule(context: Context, call: ESTree.CallExpression): boolean {
  if (call.callee.type !== "Identifier" || !SERVER_MAKERS.has(call.callee.name)) return false;

  const parent = definitionOf(context, call.callee)?.parent;

  return parent?.type === "ImportDeclaration" && SERVER_MODULES.has(parent.source.value);
}

function calledName(call: ESTree.CallExpression): string | null {
  return call.callee.type === "Identifier" ? call.callee.name : calledMethod(call);
}

function setsTimer(node: Node): boolean {
  return someWithin(
    node,
    (inner) => inner.type === "CallExpression" && TIMERS.has(calledName(inner)),
  );
}

function runsUnderDeadline(context: Context, start: Node): boolean {
  for (let call = enclosing(start, CALL); call !== null; call = enclosing(call, CALL)) {
    if (call.type !== "CallExpression" || call.callee.type !== "Identifier") continue;

    const helper = definitionOf(context, call.callee)?.node;

    if (helper !== undefined && FUNCTIONS.has(helper.type) && setsTimer(helper)) return true;
  }

  return false;
}

function dropsConnections(call: ESTree.CallExpression): boolean {
  let outermost: Node = call;

  for (
    let scope = enclosing(call, FUNCTIONS);
    scope !== null;
    scope = enclosing(scope, FUNCTIONS)
  ) {
    outermost = scope;
  }

  return someWithin(outermost, (inner) => propertyOf(inner) === "closeAllConnections");
}

function abortsLater(call: ESTree.CallExpression): boolean {
  const [callback] = call.arguments;

  return (
    calledName(call) === "setTimeout" &&
    callback !== undefined &&
    someWithin(callback, (inner) => calledMethod(inner) === "abort")
  );
}

function takesOneChunk({ id, init }: ESTree.VariableDeclarator): boolean {
  const read = init?.type === "AwaitExpression" ? init.argument : null;

  if (read === null || calledMethod(read) !== "read" || id.type !== "ObjectPattern") return false;

  const names = new Set(
    id.properties.map((property) =>
      property.type === "Property" && property.key.type === "Identifier" ? property.key.name : null,
    ),
  );

  return names.has("value") && !names.has("done");
}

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

export const boundedWaitsRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Require an own bound on every wait on something outside, where the platform's default is no wait, an endless one or one that ends too early.",
    },
    messages: {
      busy: "node:sqlite waits 0 ms for a lock unless you say otherwise, so a write beside this connection fails at once. Pass { timeout: ... }.",
      keepAlive:
        "Node closes an idle connection after 5 s, which is sooner than clients and proxies stop reusing it, so their next request fails. Set serverOptions.keepAliveTimeout above that.",
      drain:
        "close(callback) waits for every open connection with no limit. Arm a timer in the same function that calls closeAllConnections().",
      module:
        "Loading a module that the owner names can take for ever. Load it inside a helper that rejects after a deadline.",
      never:
        "Nothing can abort this signal, so the call has no deadline. Take the caller's signal, or pass AbortSignal.timeout(...).",
      blocked:
        "One timer also counts the time the thread was blocked, so an answer that has arrived is dropped as late. Use startDeadline (src/core/contract/deadline.ts).",
      forgotten:
        "A caller that forgets an optional signal compiles, and its wait then outlives the request. Take signal: AbortSignal | null, so that every caller decides.",
      chunk:
        "One read returns only the first chunk, and where the network cuts it is luck. Read until done, or through readCapped or readPrefix (src/core/kernel/capped.ts).",
    },
  },
  createOnce(context) {
    return {
      NewExpression(node) {
        const [file, options] = node.arguments;

        if (node.callee.type !== "Identifier" || node.callee.name !== "DatabaseSync") return;

        if (file?.type === "Literal" && file.value === ":memory:") return;

        if (!setsKey(context, options, "timeout")) context.report({ node, messageId: "busy" });
      },
      MemberExpression(node) {
        const { object } = node;

        if (
          propertyOf(node) === "signal" &&
          object.type === "NewExpression" &&
          object.callee.type === "Identifier" &&
          object.callee.name === "AbortController"
        ) {
          context.report({ node, messageId: "never" });
        }
      },
      ImportExpression(node) {
        if (node.source.type !== "Literal" && !runsUnderDeadline(context, node)) {
          context.report({ node, messageId: "module" });
        }
      },
      Identifier(node) {
        if (isOptionalSignal(node)) {
          context.report({ node, messageId: "forgotten" });
        }
      },
      TSPropertySignature(node) {
        if (isOptionalSignal(node)) {
          context.report({ node, messageId: "forgotten" });
        }
      },
      VariableDeclarator(node) {
        if (takesOneChunk(node)) context.report({ node, messageId: "chunk" });
      },
      CallExpression(call) {
        const [first] = call.arguments;

        if (
          madeByServerModule(context, call) &&
          !call.arguments.some((passed) => setsKey(context, passed, "keepAliveTimeout"))
        ) {
          context.report({ node: call, messageId: "keepAlive" });
        }

        if (
          calledMethod(call) === "close" &&
          first !== undefined &&
          FUNCTIONS.has(first.type) &&
          !dropsConnections(call)
        ) {
          context.report({ node: call, messageId: "drain" });
        }

        if (abortsLater(call)) context.report({ node: call, messageId: "blocked" });
      },
    };
  },
});
