import { defineRule } from "@oxlint/plugins";
import type { ESTree } from "@oxlint/plugins";

import { definitionOf } from "../shared/bindings.ts";

type Callable = ESTree.Function | ESTree.ArrowFunctionExpression;

interface Found {
  readonly started: Array<ESTree.CallExpression>;
  readonly named: Map<string, Array<Callable>>;
}

interface Followed {
  readonly callables: ReadonlyArray<Callable>;
  readonly promised: boolean;
}

const UNKNOWN: Followed = { callables: [], promised: false };

const GIVES_PROMISE = /=>\s*Promise\b/u;

const MAX_ALIAS_DEPTH = 4;

const CONTINUATIONS: ReadonlySet<string> = new Set(["then", "catch", "finally"]);

const CHANGES: ReadonlySet<string> = new Set(["add", "clear", "delete", "set"]);

function isNode(value: unknown): value is ESTree.Node {
  return (
    typeof value === "object" && value !== null && "type" in value && typeof value.type === "string"
  );
}

function childrenOf(node: ESTree.Node): ReadonlyArray<ESTree.Node> {
  return Object.entries(node)
    .flatMap(([key, value]: [string, unknown]) => (key === "parent" ? [] : [value].flat()))
    .filter((value) => isNode(value));
}

function isCallable(node: ESTree.Node | null | undefined): node is Callable {
  return (
    node?.type === "FunctionDeclaration" ||
    node?.type === "FunctionExpression" ||
    node?.type === "ArrowFunctionExpression"
  );
}

function nameOf(node: ESTree.Node): string | null {
  if (node.type === "Identifier") return node.name;

  if (node.type !== "MemberExpression" || node.computed) return null;

  return node.property.type === "PrivateIdentifier" ? `#${node.property.name}` : node.property.name;
}

function memberKey(key: ESTree.Node): string | null {
  return key.type === "PrivateIdentifier" ? `#${key.name}` : nameOf(key);
}

function calledName(callee: ESTree.Node): string | null {
  return callee.type === "Identifier" ||
    (callee.type === "MemberExpression" &&
      (callee.object.type === "ThisExpression" || callee.object.type === "Identifier"))
    ? nameOf(callee)
    : null;
}

function outsideFunctions(node: ESTree.Node): ReadonlyArray<ESTree.Node> {
  return [
    node,
    ...childrenOf(node).flatMap((child) => (isCallable(child) ? [] : outsideFunctions(child))),
  ];
}

function everyNode(node: ESTree.Node): ReadonlyArray<ESTree.Node> {
  return [node, ...childrenOf(node).flatMap((child) => everyNode(child))];
}

function boundIn(pattern: ESTree.Node): ReadonlySet<string> {
  return new Set(
    everyNode(pattern).flatMap((node) => (node.type === "Identifier" ? [node.name] : [])),
  );
}

function changedIn(node: ESTree.Node): string | null {
  if (node.type === "AssignmentExpression") return nameOf(node.left);

  if (node.type === "UpdateExpression") return nameOf(node.argument);

  return node.type === "CallExpression" &&
    node.callee.type === "MemberExpression" &&
    CHANGES.has(nameOf(node.callee) ?? "")
    ? nameOf(node.callee.object)
    : null;
}

function leaves(branch: ESTree.Statement): boolean {
  const last = branch.type === "BlockStatement" ? branch.body.at(-1) : branch;

  return last?.type === "ReturnStatement";
}

function statementsOf(node: ESTree.Statement): ReadonlyArray<ESTree.Statement> {
  return node.type === "BlockStatement" ? node.body : [node];
}

function marksBefore(statements: ReadonlyArray<ESTree.Statement>, asked: ESTree.Node): boolean {
  const names = new Set(
    everyNode(asked).flatMap((node) => {
      const name = nameOf(node);

      return name === null ? [] : [name];
    }),
  );

  for (const statement of statements) {
    if (outsideFunctions(statement).some((node) => waitedFor(node) !== null)) return false;

    const change =
      statement.type === "ExpressionStatement" ? changedIn(statement.expression) : null;

    if (change !== null && names.has(change)) return true;
  }

  return false;
}

function marksItself({ body }: Callable): boolean {
  if (body?.type !== "BlockStatement") return false;

  const statements = body.body;

  return statements.some((statement, index) => {
    if (statement.type !== "IfStatement") return false;

    return leaves(statement.consequent)
      ? marksBefore(statements.slice(index + 1), statement.test)
      : statements.length === 1 && marksBefore(statementsOf(statement.consequent), statement.test);
  });
}

function workOf(wrapped: ESTree.Node): ESTree.Node {
  const { callee } = wrapped.type === "CallExpression" ? wrapped : { callee: null };

  return callee?.type === "MemberExpression" && CONTINUATIONS.has(nameOf(callee) ?? "")
    ? workOf(callee.object)
    : wrapped;
}

function waitedFor(node: ESTree.Node): ESTree.Node | null {
  if (node.type === "AwaitExpression") return workOf(node.argument);

  if (node.type === "UnaryExpression" && node.operator === "void") return workOf(node.argument);

  const work = workOf(node);

  return work === node ? null : work;
}

export const noOverlappingIntervalRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Refuse a setInterval callback that starts asynchronous work while the run before it can still be working.",
    },
    messages: {
      overlaps:
        "This interval starts its work again while the last run may still be working. Let the callback call one function that returns at once while a run is in progress, and clear that mark when the run ends.",
    },
  },
  createOnce(context) {
    const found: Found = { started: [], named: new Map() };
    const given = new Map<Callable, ESTree.CallExpression["arguments"]>();

    const add = (name: string | null, callable: Callable): void => {
      if (name !== null) found.named.set(name, [...(found.named.get(name) ?? []), callable]);
    };

    const followed = (
      node: ESTree.Expression | ESTree.SpreadElement | ESTree.Super,
      depth = 0,
    ): Followed => {
      if (isCallable(node)) return { callables: [node], promised: false };

      if (
        node.type === "CallExpression" &&
        node.callee.type === "MemberExpression" &&
        nameOf(node.callee) === "bind"
      ) {
        return followed(node.callee.object, depth + 1);
      }

      if (node.type !== "Identifier") {
        return { callables: found.named.get(calledName(node) ?? "") ?? [], promised: false };
      }

      const definition = definitionOf(context, node);
      const made = definition?.node ?? null;

      if (definition === null || made === null || depth > MAX_ALIAS_DEPTH) return UNKNOWN;

      if (definition.type === "Parameter" && isCallable(made)) {
        const place = made.params.findIndex((each) => boundIn(each).has(node.name));
        const parameter = made.params[place];
        const handed = given.get(made)?.[place];
        const work = handed === undefined ? UNKNOWN : followed(handed, depth + 1);

        if (work.callables.length > 0) return work;

        return {
          callables: [],
          promised:
            parameter !== undefined && GIVES_PROMISE.test(context.sourceCode.getText(parameter)),
        };
      }

      if (made.type === "VariableDeclarator") {
        return made.init === null ? UNKNOWN : followed(made.init, depth + 1);
      }

      return isCallable(made) ? { callables: [made], promised: false } : UNKNOWN;
    };

    const overlaps = (work: Callable, seen: ReadonlySet<Callable>): boolean => {
      if (seen.has(work) || work.body === null || marksItself(work)) return false;

      return outsideFunctions(work.body).some((node) => {
        const waited = waitedFor(node);
        const call = waited ?? node;
        const { callables, promised } =
          call.type === "CallExpression" ? followed(call.callee) : UNKNOWN;

        if (callables.length === 0) return waited !== null || promised;

        return callables.some((callee) => {
          if (call.type === "CallExpression") given.set(callee, call.arguments);

          return overlaps(callee, new Set([...seen, work]));
        });
      });
    };

    return {
      before() {
        found.started.length = 0;
        found.named.clear();
        given.clear();
      },
      MethodDefinition({ key, value }) {
        add(memberKey(key), value);
      },
      PropertyDefinition({ key, value }) {
        if (isCallable(value)) add(memberKey(key), value);
      },
      CallExpression(call) {
        if (calledName(call.callee) === "setInterval") found.started.push(call);
      },
      "Program:exit"() {
        for (const call of found.started) {
          const [work] = call.arguments;
          const { callables, promised } = work === undefined ? UNKNOWN : followed(work);

          if (promised || callables.some((each) => overlaps(each, new Set()))) {
            context.report({ node: call, messageId: "overlaps" });
          }
        }
      },
    };
  },
});
