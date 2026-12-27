import type { Context, ESTree, Variable } from "@oxlint/plugins";

export type Node = ESTree.Node;

type FunctionNode = ESTree.Function | ESTree.ArrowFunctionExpression;

export interface StateFlag {
  readonly value: string;
  readonly set: string;
  readonly initial: ESTree.Argument | null;
  readonly declaration: ESTree.VariableDeclarator;
}

const EFFECTS = new Set(["useEffect", "useLayoutEffect", "useInsertionEffect"]);

function isNode(value: unknown): value is Node {
  return (
    typeof value === "object" &&
    value !== null &&
    "type" in value &&
    typeof value.type === "string" &&
    "range" in value
  );
}

export function isFunction(node: Node): node is FunctionNode {
  return (
    node.type === "FunctionDeclaration" ||
    node.type === "FunctionExpression" ||
    node.type === "ArrowFunctionExpression"
  );
}

export function childrenOf(context: Context, node: Node): ReadonlyArray<Node> {
  const fields: ReadonlyMap<string, unknown> = new Map(Object.entries(node));

  return (context.sourceCode.visitorKeys[node.type] ?? [])
    .flatMap((key): ReadonlyArray<unknown> => {
      const child = fields.get(key);

      return Array.isArray(child) ? child : [child];
    })
    .filter((child) => isNode(child));
}

export function nodesIn(
  context: Context,
  root: Node,
  { nested = true }: Readonly<{ nested?: boolean }> = {},
): ReadonlyArray<Node> {
  const found: Array<Node> = [];
  const pending: Array<Node> = [root];

  for (let node = pending.pop(); node !== undefined; node = pending.pop()) {
    found.push(node);

    if (nested || node === root || !isFunction(node)) {
      pending.push(...childrenOf(context, node).toReversed());
    }
  }

  return found;
}

export function functionAround(start: Node): FunctionNode | null {
  for (let node = start.parent; node !== null; node = node.parent) {
    if (isFunction(node)) return node;
  }

  return null;
}

export function nameOfFunction(node: FunctionNode): string | null {
  if (node.type !== "ArrowFunctionExpression" && node.id !== null) return node.id.name;

  const direct = node.parent;
  const wrapped =
    direct?.type === "CallExpression" && /^(?:use[A-Z]|memo$)/u.test(calleeName(direct) ?? "");
  const parent = wrapped ? direct.parent : direct;

  return parent?.type === "VariableDeclarator" && parent.id.type === "Identifier"
    ? parent.id.name
    : null;
}

export function calleeName(node: Node): string | null {
  if (node.type !== "CallExpression") return null;

  const { callee } = node;

  if (callee.type === "Identifier") return callee.name;

  return callee.type === "MemberExpression" &&
    !callee.computed &&
    callee.property.type === "Identifier"
    ? callee.property.name
    : null;
}

export function isEffect(node: Node): node is ESTree.CallExpression {
  return node.type === "CallExpression" && EFFECTS.has(calleeName(node) ?? "");
}

export function names(context: Context, root: Node, name: string): boolean {
  return nodesIn(context, root).some((node) => node.type === "Identifier" && node.name === name);
}

export function variableOf(context: Context, identifier: Node): Variable | null {
  if (identifier.type !== "Identifier") return null;

  for (
    let scope: ReturnType<typeof context.sourceCode.getScope> | null =
      context.sourceCode.getScope(identifier);
    scope !== null;
    scope = scope.upper
  ) {
    const variable = scope.set.get(identifier.name);

    if (variable !== undefined) return variable;
  }

  return null;
}

export function functionOf(context: Context, node: Node | undefined): FunctionNode | null {
  if (node === undefined) return null;

  if (isFunction(node)) return node;

  const definition = variableOf(context, node)?.defs[0]?.node;

  if (definition === undefined) return null;

  if (isFunction(definition)) return definition;

  if (definition.type !== "VariableDeclarator" || definition.init === null) return null;

  const { init } = definition;

  if (isFunction(init)) return init;

  const [wrapped] = init.type === "CallExpression" ? init.arguments : [];

  return wrapped !== undefined && isFunction(wrapped) ? wrapped : null;
}

export function statesOf(context: Context, owner: Node): ReadonlyArray<StateFlag> {
  return nodesIn(context, owner, { nested: false }).flatMap((node) => {
    if (
      node.type !== "VariableDeclarator" ||
      node.id.type !== "ArrayPattern" ||
      node.init?.type !== "CallExpression" ||
      calleeName(node.init) !== "useState"
    ) {
      return [];
    }

    const [value, set] = node.id.elements;

    return value?.type === "Identifier" && set?.type === "Identifier"
      ? [
          {
            value: value.name,
            set: set.name,
            initial: node.init.arguments[0] ?? null,
            declaration: node,
          },
        ]
      : [];
  });
}

export function stateHeldAround(context: Context, start: Node): ReadonlyArray<StateFlag> {
  const held: Array<StateFlag> = [];

  for (let owner = functionAround(start); owner !== null; owner = functionAround(owner)) {
    held.push(...statesOf(context, owner));
  }

  return held;
}

export function callsIn(context: Context, root: Node): ReadonlySet<string> {
  return new Set(
    nodesIn(context, root).flatMap((node) =>
      node.type === "CallExpression" && node.callee.type === "Identifier" ? [node.callee.name] : [],
    ),
  );
}
