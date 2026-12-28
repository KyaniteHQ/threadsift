import type { Context, ESTree, Variable } from "@oxlint/plugins";

import {
  ancestorsOf,
  calledName,
  isFunction,
  isWithin,
  methodOf,
  receiverOf,
  unwrapped,
  variableOf,
} from "./test-syntax.ts";

type Node = ESTree.Node;

const ENDS =
  /^(?:close|stop|dispose|disconnect|terminate|kill|quit|destroy|shutdown|teardown|cleanup|cleanUp|unsubscribe|unmount|unlink|unlinkSync|rm|rmSync|rmdir|rmdirSync|asyncDispose)$/u;

const CLOSER =
  /^(?:close|stop|dispose|destroy|shutdown|teardown|cleanup|cleanUp|rm|rmSync|rmdir|rmdirSync|unlink|unlinkSync|clearInterval)(?:All|Server|Database|Instance|Browser|Context|Page|Folder|Directory)?$/u;

const DISPOSER =
  /^(?:stop|unsubscribe|unwatch|unlisten|unmount|dispose|cleanup|cleanUp|teardown|close)(?:[A-Z]\w*)?$/u;

const RUNS_ON_FAILURE = /^(?:defer|adopt|onTestFinished|afterEach|afterAll|after)$/u;

const SHOWS = /^(?:console|logger|log|print|String|assert|expect|ok|equal|strictEqual|deepEqual)$/u;

const ACQUIRES = new Set(["AwaitExpression", "CallExpression", "NewExpression"]);

const STEPS = /\bawait\b|[\w\]]\(/u;

interface Release {
  readonly node: Node;
  readonly held: Node;
}

function rootOf(node: Node): Node | null {
  const bare = unwrapped(node);

  if (bare.type === "Identifier") return bare;

  if (bare.type === "MemberExpression") return rootOf(bare.object);

  return bare.type === "CallExpression" ? rootOf(bare.callee) : null;
}

function releasesOfCall(context: Context, call: ESTree.CallExpression): ReadonlyArray<Release> {
  const name = calledName(call) ?? "";
  const receiver = receiverOf(call);
  const release = (held: Node | null | undefined): ReadonlyArray<Release> =>
    held === null || held === undefined ? [] : [{ node: call, held }];

  if (receiver !== null && (name === "catch" || name === "finally" || name === "then")) {
    return releasesIn(context, receiver);
  }

  if (receiver?.type === "Identifier" && receiver.name === "Promise") {
    return call.arguments.flatMap((list) =>
      list.type === "ArrayExpression"
        ? list.elements.flatMap((each) => (each === null ? [] : releasesIn(context, each)))
        : releasesIn(context, list),
    );
  }

  const own = receiver === null ? null : rootOf(receiver);
  const isOwn = own !== null && ENDS.test(name) && variableOf(context, own)?.defs[0] !== undefined;

  if (isOwn && !/^(?:fs|promises)$/u.test(own.type === "Identifier" ? own.name : "")) {
    const [first] = call.arguments;

    return first?.type === "Identifier" && CLOSER.test(name) && own.type === "Identifier"
      ? [...release(own), ...release(first)]
      : release(own);
  }

  if (name === "once" && receiver === null) {
    const [emitter, event] = call.arguments;
    const isEnd = event?.type === "Literal" && /^(?:close|exit)$/u.test(String(event.value));

    return isEnd && emitter !== undefined ? release(rootOf(emitter)) : [];
  }

  if (call.callee.type === "Identifier" && call.arguments.length === 0 && DISPOSER.test(name)) {
    return release(call.callee);
  }

  if (!CLOSER.test(name)) return [];

  const given = call.arguments.flatMap((argument) => {
    const root = argument.type === "SpreadElement" ? null : rootOf(argument);

    return root === null ? [] : release(root);
  });

  return given.length === 0 && call.callee.type === "Identifier" ? release(call.callee) : given;
}

function releasesIn(context: Context, wrapped: Node): ReadonlyArray<Release> {
  const node = unwrapped(wrapped);

  if (node.type === "UnaryExpression" && node.operator === "void") {
    return releasesIn(context, node.argument);
  }

  if (node.type === "CallExpression") return releasesOfCall(context, node);

  if (node.type === "NewExpression" && node.callee.type === "Identifier") {
    const [executor] = node.arguments;

    if (node.callee.name !== "Promise" || executor === undefined || !isFunction(executor)) {
      return [];
    }

    const { body } = executor;

    if (body === null) return [];

    return body.type === "BlockStatement"
      ? body.body.flatMap((statement) => releasesOf(context, statement))
      : releasesIn(context, body);
  }

  return [];
}

export function releasesOf(context: Context, statement: Node): ReadonlyArray<Release> {
  if (statement.type === "ExpressionStatement") return releasesIn(context, statement.expression);

  if (statement.type === "BlockStatement") {
    return statement.body.flatMap((each) => releasesOf(context, each));
  }

  if (statement.type === "IfStatement") return releasesOf(context, statement.consequent);

  if (statement.type !== "ForOfStatement") return [];

  const inner = releasesOf(context, statement.body);
  const held = rootOf(statement.right);

  return inner.length === 0 || held === null ? [] : [{ node: statement, held }];
}

function rootIs(node: Node, identifier: Node): boolean {
  const root = rootOf(node);

  return root !== null && root.range[0] === identifier.range[0];
}

function handsOver(call: ESTree.CallExpression, given: Node): boolean {
  const name = calledName(call) ?? "";

  if (RUNS_ON_FAILURE.test(name) || CLOSER.test(name) || ENDS.test(name)) return true;

  return given.type === "Identifier" && !SHOWS.test(call.callee.type === "Identifier" ? name : "");
}

function releasesAt(identifier: Node): boolean {
  let held: Node = identifier;

  while (held.parent?.type === "MemberExpression" && held.parent.object === held) {
    held = held.parent;

    const { parent } = held;

    if (parent?.type === "CallExpression" && parent.callee === held) return true;
  }

  const { parent } = held;

  if (parent === null) return false;

  if (parent.type === "CallExpression") {
    if (parent.callee === held) return true;

    const receiver = receiverOf(parent);
    const isShown = receiver?.type === "Identifier" && SHOWS.test(receiver.name);

    return !isShown && handsOver(parent, held);
  }

  return (
    (parent.type === "ForOfStatement" && parent.right === held) ||
    (parent.type === "SpreadElement" && rootIs(parent, identifier))
  );
}

function runsAfterFailure(identifier: Node): boolean {
  return ancestorsOf(identifier).some(
    (each) =>
      (each.type === "TryStatement" &&
        each.finalizer !== null &&
        isWithin(identifier, each.finalizer)) ||
      RUNS_ON_FAILURE.test(calledName(each) ?? "") ||
      methodOf(each) === "after",
  );
}

function isReleasedOnFailure(variable: Variable): boolean {
  return variable.references.some(
    ({ identifier }) => runsAfterFailure(identifier) && releasesAt(identifier),
  );
}

function acquiredAt(context: Context, held: Node, statements: ReadonlyArray<Node>): number | null {
  const variable = variableOf(context, held);
  const definition = variable?.defs[0];

  if (variable === null || definition?.node.type !== "VariableDeclarator") return null;

  const declaration = definition.node.parent;
  const { init } = definition.node;

  if (declaration?.type !== "VariableDeclaration" || init === null) return null;

  if (declaration.kind === "using" || declaration.kind === "await using") return null;

  const isAcquired = ACQUIRES.has(init.type) || init.type === "MemberExpression";
  const at = statements.indexOf(declaration);

  return isAcquired && at !== -1 && !isReleasedOnFailure(variable) ? at : null;
}

export function lateReleases(
  context: Context,
  statements: ReadonlyArray<Node>,
): ReadonlyArray<Node> {
  const released = statements.map((statement) => releasesOf(context, statement));
  let tail = statements.length;

  while (tail > 0) {
    const last = statements[tail - 1];

    if (last?.type !== "ReturnStatement" && (released[tail - 1]?.length ?? 0) === 0) break;

    tail -= 1;
  }

  const reported = new Set<Variable | string>();

  return released.slice(tail).flatMap((releases, offset) => {
    const late = releases.find(({ held }) => {
      const from = acquiredAt(context, held, statements);

      return (
        from !== null &&
        statements
          .slice(from + 1, tail + offset)
          .some(
            (step, index) =>
              (released[from + 1 + index]?.length ?? 0) === 0 &&
              STEPS.test(context.sourceCode.getText(step)),
          )
      );
    });

    if (late === undefined) return [];

    const { held, node } = late;
    const resource = variableOf(context, held) ?? held.type;

    if (reported.has(resource)) return [];

    reported.add(resource);

    return [node];
  });
}
