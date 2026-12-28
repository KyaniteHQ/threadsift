import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree } from "@oxlint/plugins";

import { definitionOf, importedFrom, isParameter, resolved } from "../shared/bindings.ts";
import {
  calledMethod,
  calledName,
  enclosing,
  FUNCTIONS,
  keyOf,
  namesWithin,
  propertyOf,
  someWithin,
} from "../shared/tree.ts";

type Node = ESTree.Node;

const SERVER_MAKERS: ReadonlySet<string | null> = new Set([
  "Server",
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

const SOCKET_MODULES: ReadonlySet<string> = new Set(["node:net"]);

const SQLITE_MODULES: ReadonlySet<string> = new Set(["node:sqlite"]);

const EVENT_MODULES: ReadonlySet<string> = new Set(["node:events"]);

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

function heldAs(context: Context, made: Node): string | null {
  const { parent } = made;

  if (parent?.type === "VariableDeclarator") return context.sourceCode.getText(parent.id);

  if (parent?.type === "AssignmentExpression") return context.sourceCode.getText(parent.left);

  return parent?.type === "ConditionalExpression" || parent?.type === "AwaitExpression"
    ? heldAs(context, parent)
    : null;
}

function setsLater(context: Context, made: Node, key: string): boolean {
  const server = heldAs(context, made);

  return (
    server !== null &&
    someWithin(
      context.sourceCode.ast,
      (inner) =>
        inner.type === "AssignmentExpression" &&
        inner.left.type === "MemberExpression" &&
        propertyOf(inner.left) === key &&
        context.sourceCode.getText(inner.left.object) === server,
    )
  );
}

function isFixedText(context: Context, node: Node): boolean {
  const text = resolved(context, node);

  return (
    text.type === "Literal" ||
    (text.type === "Identifier" &&
      definitionOf(context, text)?.parent?.type === "ImportDeclaration") ||
    (text.type === "TemplateLiteral" &&
      text.expressions.every((each) => isFixedText(context, each)))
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

function isRace(call: Node): boolean {
  return (
    call.type === "CallExpression" &&
    calledMethod(call) === "race" &&
    call.callee.type === "MemberExpression" &&
    call.callee.object.type === "Identifier" &&
    call.callee.object.name === "Promise"
  );
}

function racesLater(context: Context, start: Node): boolean {
  const { parent } = start;

  if (parent?.type !== "VariableDeclarator" || parent.id.type !== "Identifier") return false;

  const { name } = parent.id;

  return someWithin(
    enclosing(start, FUNCTIONS) ?? context.sourceCode.ast,
    (inner) => isRace(inner) && namesWithin(inner, name),
  );
}

function runsUnderDeadline(context: Context, start: Node): boolean {
  if (racesLater(context, start)) return true;

  for (let call = enclosing(start, CALL); call !== null; call = enclosing(call, CALL)) {
    if (isRace(call)) return true;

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

function importsFrom(context: Context, modules: ReadonlySet<string>): boolean {
  return context.sourceCode.ast.body.some(
    (statement) => statement.type === "ImportDeclaration" && modules.has(statement.source.value),
  );
}

function typeOf(context: Context, node: Node): Node | null {
  const declared = node.type === "Identifier" ? definitionOf(context, node)?.name : undefined;

  return declared?.type === "Identifier" ? (declared.typeAnnotation ?? null) : null;
}

function comesFrom(context: Context, node: Node, modules: ReadonlySet<string>): boolean {
  const made = resolved(context, node);

  if (made.type === "CallExpression" || made.type === "NewExpression") {
    return SERVER_MAKERS.has(importedFrom(context, made.callee, modules));
  }

  const type = typeOf(context, node);

  return (
    type !== null &&
    someWithin(type, (inner) =>
      /Server(?:Type)?$/u.test(importedFrom(context, inner, modules) ?? ""),
    )
  );
}

function isServer(context: Context, node: Node): boolean {
  if (node.type === "Identifier") {
    if (comesFrom(context, node, SERVER_MODULES)) return true;

    if (comesFrom(context, node, SOCKET_MODULES)) return false;
  }

  const name = node.type === "Identifier" ? node.name : (propertyOf(node) ?? "");
  const type = typeOf(context, node);

  return (
    !importsFrom(context, SOCKET_MODULES) &&
    (/server$/iu.test(name) ||
      (type !== null &&
        someWithin(
          type,
          (inner) => inner.type === "Identifier" && /Server(?:Type)?$/u.test(inner.name),
        )))
  );
}

function dropsConnections(context: Context, scope: Node, server: string, wait: Node): boolean {
  return someWithin(scope, (inner) => {
    if (inner.type !== "CallExpression" || isWithin(inner, wait)) return false;

    if (inner.callee.type === "MemberExpression") {
      return (
        calledMethod(inner) === "closeAllConnections" &&
        context.sourceCode.getText(inner.callee.object) === server
      );
    }

    const at = inner.arguments.findIndex((each) => context.sourceCode.getText(each) === server);
    const helper = at === -1 ? null : resolved(context, inner.callee);
    const parameter = helper !== null && "params" in helper ? helper.params[at] : undefined;

    return (
      helper !== null &&
      parameter?.type === "Identifier" &&
      dropsConnections(context, helper, parameter.name, wait)
    );
  });
}

function isWithin(inner: Node, outer: Node): boolean {
  return outer.range[0] <= inner.range[0] && inner.range[1] <= outer.range[1];
}

function closedServer(context: Context, node: ESTree.MemberExpression): Node | null {
  const { object, parent } = node;

  if (!isServer(context, object)) return null;

  if (node.computed) {
    return propertyOf(node.property) === "asyncDispose" ? object : null;
  }

  if (propertyOf(node) !== "close") return null;

  const isCalled = parent.type === "CallExpression" && parent.callee === node;

  return isCalled && parent.arguments.length === 0 ? null : object;
}

function awaitedClose(context: Context, call: ESTree.CallExpression): Node | null {
  const [server, event] = call.arguments;
  const name = importedFrom(context, call.callee, EVENT_MODULES);

  return name === "once" &&
    server !== undefined &&
    event?.type === "Literal" &&
    event.value === "close" &&
    isServer(context, server)
    ? server
    : null;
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
        "A server that closes waits for every open connection with no limit. Arm a timer in the same function that calls closeAllConnections() on this server.",
      module:
        "Loading a module that the owner names can take for ever. Load it inside Promise.race with a deadline, or a helper that rejects after one.",
    },
  },
  createOnce(context) {
    const checkKeepAlive = (made: ESTree.CallExpression | ESTree.NewExpression) => {
      if (
        SERVER_MAKERS.has(importedFrom(context, made.callee, SERVER_MODULES)) &&
        !made.arguments.some((passed) => setsKey(context, passed, "keepAliveTimeout")) &&
        !setsLater(context, made, "keepAliveTimeout")
      ) {
        context.report({ node: made, messageId: "keepAlive" });
      }
    };

    const checkClose = (node: Node, server: Node) => {
      const name = context.sourceCode.getText(server);

      if (!dropsConnections(context, outermostOf(node), name, node)) {
        context.report({ node, messageId: "drain" });
      }
    };

    return {
      NewExpression(node) {
        checkKeepAlive(node);

        const [file, options] = node.arguments;

        const maker =
          importedFrom(context, node.callee, SQLITE_MODULES) ??
          (node.callee.type === "Identifier" ? node.callee.name : null);

        if (maker !== "DatabaseSync") return;

        if (file?.type === "Literal" && file.value === ":memory:") return;

        if (!setsKey(context, options, "timeout")) context.report({ node, messageId: "busy" });
      },
      ImportExpression(node) {
        if (!isFixedText(context, node.source) && !runsUnderDeadline(context, node)) {
          context.report({ node, messageId: "module" });
        }
      },
      CallExpression(call) {
        checkKeepAlive(call);

        const server = awaitedClose(context, call);

        if (server !== null) checkClose(call, server);
      },
      MemberExpression(node) {
        const server = closedServer(context, node);

        if (server !== null) {
          checkClose(node.parent.type === "CallExpression" ? node.parent : node, server);
        }
      },
    };
  },
});
