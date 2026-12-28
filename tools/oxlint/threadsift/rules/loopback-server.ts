import { defineRule } from "@oxlint/plugins";
import type { Context, ESTree } from "@oxlint/plugins";

import { definitionOf } from "../shared/bindings.ts";
import {
  bindingOf,
  bodyOf,
  childCall,
  importedCall,
  isSame,
  namesIn,
  receiverNode,
  sourceOf,
  valueIn,
} from "../shared/tool-calls.ts";
import { calledMethod, enclosing, FUNCTIONS, someWithin } from "../shared/tree.ts";

type Node = ESTree.Node;

const LOOPBACK: ReadonlySet<unknown> = new Set(["127.0.0.1", "::1", "localhost"]);
const HOST_KEYS: ReadonlySet<string> = new Set(["HOST", "host", "hostname"]);
const EVERY_ADDRESS = /(?:^|[=\s])(?:0\.0\.0\.0|\[?::\]?)(?::\d+)?$/u;
const EVERYWHERE: ReadonlySet<unknown> = new Set([true, "0.0.0.0", "::"]);
const PATHS: ReadonlySet<string> = new Set(["join", "resolve"]);
const HOST_NAME = /address|bind|host|loopback/iu;
const TRIES: ReadonlySet<string> = new Set(["TryStatement"]);
const CONVERTS: ReadonlySet<string> = new Set(["Number", "String"]);
const PORT_NAME = /^\w*port\b/iu;
const PORT_FINDERS = /^(?:detect-port|find-free-ports?|get-port(?:-\S+)?|portfinder|portscanner)$/u;
const EVERY_HOST_BY_DEFAULT = /^(?:--host|http\.server)$/u;
const PORT = /^\s*\d+\s*$/u;
const SERVERS: ReadonlySet<string> = new Set(["node:http", "node:https", "node:net"]);
const HONO: ReadonlySet<string> = new Set(["@hono/node-server"]);

function staysLocal(context: Context, host: Node | null | undefined): boolean {
  if (host === null || host === undefined) return false;

  const source = sourceOf(context, host);

  if (source.type === "Identifier") return HOST_NAME.test(source.name);

  return source.type === "Literal" ? LOOPBACK.has(source.value) : !("params" in source);
}

function isUnset(context: Context, value: Node | null): boolean {
  const source = value === null ? null : sourceOf(context, value);

  return (
    source === null ||
    (source.type === "Identifier" && source.name === "undefined") ||
    (source.type === "Literal" && source.value === "")
  );
}

function environmentOf(context: Context, value: Node): Node {
  const source = sourceOf(context, value);
  const made = source.type === "CallExpression" ? bodyOf(context, source.callee) : null;
  let object: Node | null = null;

  if (made === null) return source;

  someWithin(made, (inner) => {
    object ??= inner.type === "ObjectExpression" ? inner : null;

    return object !== null;
  });

  return object ?? source;
}

function isSocketPath(context: Context, target: Node): boolean {
  if (target.type === "Literal") {
    return typeof target.value === "string" && !PORT.test(target.value);
  }
  if (target.type === "TemplateLiteral") {
    return target.quasis.some(({ value }) => !PORT.test(value.raw) && value.raw !== "");
  }
  if (target.type === "ObjectExpression") return valueIn(context, target, "path") !== null;

  return (
    target.type === "CallExpression" &&
    target.callee.type === "Identifier" &&
    PATHS.has(target.callee.name)
  );
}

const isMadeHere = (context: Context, server: Node | null): boolean => {
  const made = server === null ? null : sourceOf(context, server);

  return made?.type === "CallExpression" && importedCall(context, made, SERVERS) === "createServer";
};

const isEverywhere = (host: Node | null | undefined): boolean =>
  host?.parent?.type === "Property" && host.type === "Literal" && EVERYWHERE.has(host.value);

const opensByDefault = (call: ESTree.CallExpression): boolean =>
  someWithin(call, (inner) => {
    if (inner.type !== "ArrayExpression") return false;

    const words = inner.elements.map((each) => (each?.type === "Literal" ? each.value : null));
    const at = words.findIndex((word) => EVERY_HOST_BY_DEFAULT.test(String(word)));

    if (at === -1 || words.includes("--bind")) return false;

    return (
      words[at] === "http.server" ||
      inner.elements[at + 1] === undefined ||
      String(words[at + 1] ?? "").startsWith("-")
    );
  });

const spreadsUnknown = (context: Context, node: Node): boolean =>
  node.type === "ObjectExpression" &&
  node.properties.some(
    (each) =>
      each.type === "SpreadElement" &&
      sourceOf(context, each.argument).type !== "ObjectExpression" &&
      context.sourceCode.getText(each.argument) !== "process.env",
  );

function scopeOf(context: Context, name: Node): Node {
  const { ast } = context.sourceCode;

  if (name.type !== "Identifier") return ast;

  const definition = definitionOf(context, name);

  if (definition === null) return ast;

  return definition.type === "Parameter"
    ? definition.node
    : (enclosing(definition.node, FUNCTIONS) ?? ast);
}

const IN_ORDER: ReadonlySet<string | null> = new Set([
  "catch",
  "close",
  "finally",
  "listen",
  "on",
  "once",
  "setTimeout",
  "then",
]);

function runsInOrder(close: Node, scope: Node): boolean {
  for (let run = enclosing(close, FUNCTIONS); run !== null; run = enclosing(run, FUNCTIONS)) {
    if (isSame(run, scope)) return true;

    const { parent } = run;
    const isCallback =
      (parent?.type === "NewExpression" && parent.arguments.some((each) => each === run)) ||
      (parent?.type === "CallExpression" && IN_ORDER.has(calledMethod(parent)));

    if (!isCallback) return false;
  }

  return scope.type === "Program";
}

const isPlain = (init: Node): boolean =>
  !someWithin(
    init,
    (inner) =>
      inner.type === "AwaitExpression" ||
      (inner.type === "CallExpression" &&
        !(inner.callee.type === "Identifier" && CONVERTS.has(inner.callee.name))),
  );

function portsOf(context: Context, server: string, scope: Node): ReadonlySet<string> {
  const names = new Set<string>();
  const add = (node: Node): void => {
    for (const name of namesIn(context, node)) if (name !== server) names.add(name);
  };

  for (let known = -1; known < names.size;) {
    known = names.size;
    someWithin(scope, (inner) => {
      if (inner.type !== "VariableDeclarator" || inner.init === null) return false;

      const { id, init } = inner;
      const from = FUNCTIONS.has(init.type) ? new Set<string>() : namesIn(context, init);
      const isAddress =
        from.has(server) && someWithin(init, (part) => calledMethod(part) === "address");

      if (isAddress || (isPlain(init) && [...from].some((name) => names.has(name)))) add(id);
      if (id.type === "ObjectPattern" && namesIn(context, id).has(server)) {
        for (const property of id.properties) {
          if (PORT_NAME.test(context.sourceCode.getText(property))) add(property);
        }
      }

      return false;
    });
  }

  return names;
}

function handsPortOn(context: Context, close: ESTree.CallExpression): boolean {
  const server = receiverNode(close);
  const name = bindingOf(context, server);

  if (server === null || name === null) return false;

  const scope = scopeOf(context, server);

  if (!runsInOrder(close, scope)) return false;

  const ports = portsOf(context, name, scope);
  const isAddress = (node: Node): boolean =>
    calledMethod(node) === "address" &&
    node.type === "CallExpression" &&
    bindingOf(context, receiverNode(node)) === name;
  const isPort = (node: Node): boolean =>
    isAddress(node) || (node.type === "Identifier" && ports.has(bindingOf(context, node) ?? ""));
  const attempt = enclosing(close, TRIES);
  const isLast =
    attempt?.type === "TryStatement" &&
    attempt.finalizer !== null &&
    attempt.finalizer.range[0] < close.range[0] &&
    attempt.finalizer.range[1] >= close.range[1];

  return (
    someWithin(scope, (inner) => inner.range[0] > close.range[0] && isPort(inner)) ||
    (isLast &&
      someWithin(
        attempt.block,
        (inner) => inner.type === "ReturnStatement" && someWithin(inner, isPort),
      ))
  );
}

export const loopbackServerRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description: "Require a server that a tool or a test starts to listen on this machine only.",
    },
    messages: {
      open: "Without a loopback host the server listens on every network interface, so anyone on the network reaches it. Name the host 127.0.0.1: HOST for an Instance, the second argument of listen, or hostname for serve.",
      handed:
        "Another process can take this port between the close and the start that uses its number. Keep the server open, or start the other program on port 0 and read the port it reports.",
    },
  },
  createOnce(context) {
    return {
      ImportDeclaration(from) {
        if (PORT_FINDERS.test(from.source.value)) {
          context.report({ node: from, messageId: "handed" });
        }
      },
      Property(property) {
        const name = property.key.type === "Identifier" ? property.key.name : null;
        const { value } = property;

        if (name !== null && HOST_KEYS.has(name)) {
          const host = sourceOf(context, value);

          if (host.type === "Literal" && EVERYWHERE.has(host.value)) {
            context.report({ node: property, messageId: "open" });
          }
        }

        if (name !== "env") return;

        const environment = environmentOf(context, value);

        if (
          valueIn(context, environment, "PORT") !== null &&
          isUnset(context, valueIn(context, environment, "HOST")) &&
          !spreadsUnknown(context, environment)
        ) {
          context.report({ node: value, messageId: "open" });
        }
      },
      NewExpression(made) {
        const [options] = made.arguments;

        if (
          made.callee.type === "Identifier" &&
          made.callee.name.endsWith("Server") &&
          valueIn(context, options, "port") !== null &&
          !staysLocal(context, valueIn(context, options, "host"))
        ) {
          context.report({ node: made, messageId: "open" });
        }
      },
      CallExpression(call) {
        if (calledMethod(call) === "close" && handsPortOn(context, call)) {
          context.report({ node: call, messageId: "handed" });
        }

        const [first, second] = call.arguments;

        if (first === undefined) {
          if (calledMethod(call) === "listen" && isMadeHere(context, receiverNode(call))) {
            context.report({ node: call, messageId: "open" });
          }

          return;
        }

        const target = sourceOf(context, first);

        if (
          childCall(context, call) !== null &&
          someWithin(
            call,
            (inner) =>
              inner.type === "Literal" &&
              typeof inner.value === "string" &&
              EVERY_ADDRESS.test(inner.value),
          )
        ) {
          context.report({ node: call, messageId: "open" });
        }

        if (childCall(context, call) !== null && opensByDefault(call)) {
          context.report({ node: call, messageId: "open" });
        }

        if (importedCall(context, call, HONO) === "serve") {
          if (!staysLocal(context, valueIn(context, first, "hostname"))) {
            context.report({ node: call, messageId: "open" });
          }

          return;
        }

        if (calledMethod(call) !== "listen") return;

        const host = target.type === "ObjectExpression" ? valueIn(context, target, "host") : second;

        if (!isSocketPath(context, target) && !staysLocal(context, host) && !isEverywhere(host)) {
          context.report({ node: call, messageId: "open" });
        }
      },
    };
  },
});
