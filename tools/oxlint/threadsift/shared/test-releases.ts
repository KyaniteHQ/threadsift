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
  /^(?:close|stop|dispose|disconnect|terminate|kill|quit|destroy|shutdown|teardown|cleanup|cleanUp|unsubscribe|unmount|mockRestore|unlink|unlinkSync|rm|rmSync|rmdir|rmdirSync|asyncDispose)$/u;

const CLOSER =
  /^(?:close|stop|dispose|destroy|shutdown|teardown|cleanup|cleanUp|rm|rmSync|rmdir|rmdirSync|unlink|unlinkSync|clearInterval)(?:All|Server|Database|Instance|Browser|Context|Page|Folder|Directory)?$/u;

const DISPOSER =
  /^(?:stop|unsubscribe|unwatch|unlisten|unmount|dispose|cleanup|cleanUp|teardown|close|restore)(?:[A-Z]\w*)?$/u;

const RESTORES = new Map([
  ["useRealTimers", "useFakeTimers"],
  ["restoreAllMocks", "spyOn"],
  ["unstubAllGlobals", "stubGlobal"],
  ["unstubAllEnvs", "stubEnv"],
]);

const RUNS_ON_FAILURE = /^(?:defer|adopt|onTestFinished|afterEach|afterAll|after)$/u;

const SHOWS = /^(?:console|logger|log|print|String|assert|expect|ok|equal|strictEqual|deepEqual)$/u;

const WRITES_BACK =
  /^(?:patch|put|post|send|exec|(?:set|write|restore|update|save)(?:[A-Z]\w*)?)$/u;

const SAVED_BEFORE = /^(?:before|previous|original|saved|old|prior|initial)(?:[A-Z]\w*)?$/u;

const SHARED_STATE = /^(?:process\.env\b|globalThis\.|window\.|document\.)/u;

const SET_HERE = "set:";

const ACQUIRES = new Set(["AwaitExpression", "CallExpression", "NewExpression"]);

const STEPS = /\bawait\b|[\w\]]\(/u;

interface Release {
  readonly node: Node;
  readonly held: Node | string;
}

function rootOf(node: Node): Node | null {
  const bare = unwrapped(node);

  if (bare.type === "Identifier") return bare;

  if (bare.type === "MemberExpression") return rootOf(bare.object);

  return bare.type === "CallExpression" ? rootOf(bare.callee) : null;
}

function valuesGiven(argument: ESTree.Argument): ReadonlyArray<Node> {
  if (argument.type === "SpreadElement") return [];

  if (argument.type !== "ObjectExpression") return [argument];

  const values: Array<Node> = [];

  for (const property of argument.properties) {
    if (property.type === "Property") values.push(property.value);
  }

  return values;
}

function savedIn(call: ESTree.CallExpression): Node | null {
  return (
    call.arguments
      .flatMap((argument) => valuesGiven(argument))
      .find((each) => each.type === "Identifier" && SAVED_BEFORE.test(each.name)) ?? null
  );
}

function releasesOfCall(context: Context, call: ESTree.CallExpression): ReadonlyArray<Release> {
  const name = calledName(call) ?? "";
  const receiver = receiverOf(call);
  const release = (held: Node | null | undefined): ReadonlyArray<Release> =>
    held === null || held === undefined ? [] : [{ node: call, held }];

  if (receiver?.type === "Identifier" && receiver.name === "vi") {
    const fake = RESTORES.get(name);

    return fake === undefined ? [] : [{ node: call, held: fake }];
  }

  const written = WRITES_BACK.test(name) ? savedIn(call) : null;

  if (written !== null) return release(written);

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

  if (node.type === "UnaryExpression" && node.operator === "delete") {
    const member = context.sourceCode.getText(node.argument);

    return SHARED_STATE.test(member) ? [{ node, held: `${SET_HERE}${member}` }] : [];
  }

  if (node.type !== "AssignmentExpression" || node.right.type !== "Identifier") return [];

  const saved = variableOf(context, node.right)?.defs[0]?.node;
  const { sourceCode } = context;

  return saved?.type === "VariableDeclarator" &&
    saved.init !== null &&
    saved.init.type === "MemberExpression" &&
    sourceCode.getText(saved.init) === sourceCode.getText(node.left)
    ? [{ node, held: node.right }]
    : [];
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

  if (parent.type === "AssignmentExpression") return parent.right === held;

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

function isRestoredAnyway(
  context: Context,
  fake: string,
  statements: ReadonlyArray<Node>,
): boolean {
  const [first] = statements;
  const restore = [...RESTORES].find(([, faked]) => faked === fake)?.[0] ?? "";

  return (
    first !== undefined &&
    ancestorsOf(first).some(
      (each) =>
        each.type === "TryStatement" &&
        each.finalizer !== null &&
        context.sourceCode.getText(each.finalizer).includes(`vi.${restore}(`),
    )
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

function assignedAt(
  context: Context,
  member: string,
  statements: ReadonlyArray<Node>,
): number | null {
  const at = statements.findIndex((statement) =>
    context.sourceCode.getText(statement).includes(`${member} =`),
  );
  const isRestored = ancestorsOf(statements[0] ?? context.sourceCode.ast).some(
    (each) =>
      each.type === "TryStatement" &&
      each.finalizer !== null &&
      context.sourceCode.getText(each.finalizer).includes(member),
  );

  return at === -1 || isRestored ? null : at;
}

function heldAt(context: Context, held: Node | string, statements: ReadonlyArray<Node>) {
  if (typeof held !== "string") return acquiredAt(context, held, statements);

  return held.startsWith(SET_HERE)
    ? assignedAt(context, held.slice(SET_HERE.length), statements)
    : fakedAt(context, held, statements);
}

function fakedAt(context: Context, call: string, statements: ReadonlyArray<Node>): number | null {
  const at = statements.findIndex((statement) =>
    context.sourceCode.getText(statement).includes(`vi.${call}(`),
  );

  return at === -1 || isRestoredAnyway(context, call, statements) ? null : at;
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
      const from = heldAt(context, held, statements);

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
    const resource = typeof held === "string" ? held : (variableOf(context, held) ?? held.type);

    if (reported.has(resource)) return [];

    reported.add(resource);

    return [node];
  });
}

const OPENS =
  /(?:\bnew DatabaseSync(?!\(\s*["']:memory:)|\bInstance\.start|\b(?:spawn|fork|newContext|newPage|serve|createServer|listen|mkdtemp|mkdtempSync)|\b(?:launch|start|open|boot)(?:ed)?(?:[A-Z]\w*)?(?:Instance|Server|Browser|Database))\(/u;

const HELD = /\.(?:use|adopt|defer)\(|\bonTestFinished\(/u;

function handsOut(identifier: Node, statement: Node): boolean {
  if (!isWithin(identifier, statement)) return false;

  const isClosedOver = ancestorsOf(identifier).some(
    (each) => isFunction(each) && isWithin(each, statement),
  );
  const { parent } = identifier;

  return isClosedOver || !(parent?.type === "MemberExpression" && parent.object === identifier);
}

function returnsIt(variable: Variable, statement: Node): boolean {
  return (
    statement.type === "ReturnStatement" &&
    variable.references.some(({ identifier }) => handsOut(identifier, statement))
  );
}

export function unheldOpens(
  context: Context,
  statements: ReadonlyArray<Node>,
): ReadonlyArray<Node> {
  const { sourceCode } = context;

  return statements.filter((statement, at) => {
    if (statement.type !== "VariableDeclaration" || statement.kind.includes("using")) return false;

    const [declarator] = statement.declarations;
    const id = declarator?.id;
    const text = declarator?.init === null ? "" : sourceCode.getText(declarator?.init ?? statement);

    if (id?.type !== "Identifier" || !OPENS.test(text) || HELD.test(text)) return false;

    const variable = variableOf(context, id);

    if (variable === null || isReleasedOnFailure(variable)) return false;

    const rest = statements.slice(at + 1);
    const end = rest.findIndex((later) => returnsIt(variable, later));

    const isReleased = rest
      .slice(0, Math.max(end, 0))
      .some((step) =>
        releasesOf(context, step).some(
          ({ held }) => typeof held !== "string" && variableOf(context, held) === variable,
        ),
      );

    return (
      end > 0 &&
      !isReleased &&
      rest.slice(0, end).some((step) => {
        const own = sourceCode.getText(step);

        return STEPS.test(own) && !HELD.test(own) && step.type !== "TryStatement";
      })
    );
  });
}
