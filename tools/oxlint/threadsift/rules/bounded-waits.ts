import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree } from "@oxlint/plugins";

import { importedFrom, isParameter, resolved } from "../shared/bindings.ts";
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

const SERVER_MAKERS: ReadonlySet<string | null> = new Set([
  "serve",
  "createServer",
  "createAdaptorServer",
]);

const SERVER_MODULES: ReadonlySet<string> = new Set([
  "@hono/node-server",
  "node:http",
  "node:http2",
  "node:https",
]);

const CALL: ReadonlySet<string> = new Set(["CallExpression"]);

function setsKey(context: Context, node: Node | undefined, key: string): boolean {
  if (node === undefined) return false;

  const given = resolved(context, node);

  if (given.type === "ConditionalExpression") {
    return setsKey(context, given.consequent, key) && setsKey(context, given.alternate, key);
  }

  if (given.type !== "ObjectExpression") return false;

  return given.properties.some((property) => {
    if (property.type === "SpreadElement") return setsKey(context, property.argument, key);

    if (keyOf(property) !== key) return setsKey(context, property.value, key);

    return property.value.type !== "Literal" || property.value.value !== 0;
  });
}

function setsLater(program: Node, key: string): boolean {
  return someWithin(
    program,
    (inner) => inner.type === "AssignmentExpression" && propertyOf(inner.left) === key,
  );
}

function timedCallback(context: Context, node: Node): Node | null {
  if (node.type !== "CallExpression" || calledName(node) !== "setTimeout") return null;

  const [callback] = node.arguments;

  return callback === undefined ? null : resolved(context, callback);
}

function settlesInTime(context: Context, node: Node): boolean {
  const callback = timedCallback(context, node);

  return (
    callback !== null &&
    someWithin(callback, (inner) => inner.type === "Identifier" && isParameter(context, inner))
  );
}

function runsUnderDeadline(context: Context, start: Node): boolean {
  for (let call = enclosing(start, CALL); call !== null; call = enclosing(call, CALL)) {
    if (call.type !== "CallExpression" || call.callee.type !== "Identifier") continue;

    const helper = resolved(context, call.callee);

    if (
      FUNCTIONS.has(helper.type) &&
      someWithin(helper, (inner) => settlesInTime(context, inner))
    ) {
      return true;
    }
  }

  return false;
}

function outermostOf(start: Node): Node {
  let outermost = start;

  for (
    let scope = enclosing(start, FUNCTIONS);
    scope !== null;
    scope = enclosing(scope, FUNCTIONS)
  ) {
    outermost = scope;
  }

  return outermost;
}

function dropsConnections(context: Context, call: ESTree.CallExpression): boolean {
  return someWithin(outermostOf(call), (inner) => {
    const callback = timedCallback(context, inner);

    return (
      callback !== null &&
      someWithin(callback, (each) => calledMethod(each) === "closeAllConnections")
    );
  });
}

function waitsForClose(context: Context, call: ESTree.CallExpression): boolean {
  const [callback] = call.arguments;

  if (calledMethod(call) !== "close" || callback === undefined) return false;

  return FUNCTIONS.has(resolved(context, callback).type) || isParameter(context, callback);
}

export const boundedWaitsRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Require an own bound on a wait on something outside, where the platform's default is no wait, an endless one or one that ends too early.",
    },
    messages: {
      busy: "node:sqlite waits 0 ms for a lock unless you say otherwise, so a write beside this connection fails at once. Pass { timeout: ... }.",
      keepAlive:
        "Node closes an idle connection after 5 s, which is sooner than clients and proxies stop reusing it, so their next request fails. Set serverOptions.keepAliveTimeout above that.",
      drain:
        "close(callback) waits for every open connection with no limit. Arm a timer in the same function that calls closeAllConnections().",
      module:
        "Loading a module that the owner names can take for ever. Load it inside a helper that rejects after a deadline.",
    },
  },
  createOnce(context) {
    return {
      NewExpression(node) {
        const [file, options] = node.arguments;
        const maker =
          node.callee.type === "Identifier" ? node.callee.name : propertyOf(node.callee);

        if (maker !== "DatabaseSync") return;

        if (file?.type === "Literal" && file.value === ":memory:") return;

        if (!setsKey(context, options, "timeout")) context.report({ node, messageId: "busy" });
      },
      ImportExpression(node) {
        if (node.source.type !== "Literal" && !runsUnderDeadline(context, node)) {
          context.report({ node, messageId: "module" });
        }
      },
      CallExpression(call) {
        if (
          SERVER_MAKERS.has(importedFrom(context, call.callee, SERVER_MODULES)) &&
          !call.arguments.some((passed) => setsKey(context, passed, "keepAliveTimeout")) &&
          !setsLater(context.sourceCode.ast, "keepAliveTimeout")
        ) {
          context.report({ node: call, messageId: "keepAlive" });
        }

        if (waitsForClose(context, call) && !dropsConnections(context, call)) {
          context.report({ node: call, messageId: "drain" });
        }
      },
    };
  },
});
