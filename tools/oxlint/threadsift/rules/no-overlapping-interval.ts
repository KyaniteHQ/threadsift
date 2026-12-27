import { defineRule } from "@oxlint/plugins";
import type { ESTree } from "@oxlint/plugins";

type Callable = ESTree.Function | ESTree.ArrowFunctionExpression;

interface Found {
  readonly started: Array<ESTree.CallExpression>;
  readonly named: Map<string, Array<Callable>>;
}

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

function marksItself({ body }: Callable): boolean {
  if (body?.type !== "BlockStatement") return false;

  const changed = new Set(everyNode(body).map((node) => changedIn(node)));

  return body.body.some(
    (statement) =>
      statement.type === "IfStatement" &&
      leaves(statement.consequent) &&
      everyNode(statement.test).some((node) => {
        const name = nameOf(node);

        return name !== null && changed.has(name);
      }),
  );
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

    const add = (name: string | null, callable: Callable): void => {
      if (name !== null) found.named.set(name, [...(found.named.get(name) ?? []), callable]);
    };

    const callablesAt = (node: ESTree.Node | undefined): ReadonlyArray<Callable> => {
      if (node === undefined) return [];

      if (isCallable(node)) return [node];

      const bound =
        node.type === "CallExpression" &&
        node.callee.type === "MemberExpression" &&
        nameOf(node.callee) === "bind"
          ? node.callee.object
          : node;

      return found.named.get(calledName(bound) ?? "") ?? [];
    };

    const overlaps = (work: Callable, seen: Set<Callable>): boolean => {
      if (seen.has(work) || work.body === null || marksItself(work)) return false;

      seen.add(work);

      return outsideFunctions(work.body).some((node) => {
        const waited = waitedFor(node);
        const call = waited ?? node;
        const callees = call.type === "CallExpression" ? callablesAt(call.callee) : [];

        return callees.length === 0
          ? waited !== null
          : callees.some((callee) => overlaps(callee, seen));
      });
    };

    return {
      before() {
        found.started.length = 0;
        found.named.clear();
      },
      MethodDefinition({ key, value }) {
        add(memberKey(key), value);
      },
      PropertyDefinition({ key, value }) {
        if (isCallable(value)) add(memberKey(key), value);
      },
      FunctionDeclaration(node) {
        add(node.id?.name ?? null, node);
      },
      VariableDeclarator({ id, init }) {
        if (id.type === "Identifier" && isCallable(init)) add(id.name, init);
      },
      CallExpression(call) {
        if (calledName(call.callee) === "setInterval") found.started.push(call);
      },
      "Program:exit"() {
        for (const call of found.started) {
          const works = callablesAt(call.arguments[0]);

          if (works.some((work) => overlaps(work, new Set()))) {
            context.report({ node: call, messageId: "overlaps" });
          }
        }
      },
    };
  },
});
