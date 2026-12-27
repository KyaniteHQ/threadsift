import type { Context, ESTree, Variable } from "@oxlint/plugins";

export type Node = ESTree.Node;

export type FunctionNode = ESTree.Function | ESTree.ArrowFunctionExpression;

export interface StateFlag {
  readonly value: string;
  readonly set: string;
  readonly initial: ESTree.Argument | null;
  readonly reduces: boolean;
  readonly declaration: ESTree.VariableDeclarator;
}

const DEPTH_MAX = 8;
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

export function functionOf(context: Context, node: Node | null | undefined): FunctionNode | null {
  if (node === undefined || node === null) return null;

  const at = valueOf(context, node);

  if (isFunction(at)) return at;

  if (at.type === "CallExpression" && /^(?:use[A-Z]|memo$)/u.test(calleeName(at) ?? "")) {
    return functionOf(context, at.arguments[0]);
  }

  const definition = variableOf(context, at)?.defs[0]?.node;

  return definition?.type === "FunctionDeclaration" && definition.id?.name === nameOfNode(at)
    ? definition
    : null;
}

function nameOfNode(node: Node): string | null {
  return node.type === "Identifier" ? node.name : null;
}

const STATE_HOOKS = new Set(["useState", "useReducer"]);

export function statesOf(context: Context, owner: Node): ReadonlyArray<StateFlag> {
  return nodesIn(context, owner, { nested: false }).flatMap((node) => {
    if (
      node.type !== "VariableDeclarator" ||
      node.id.type !== "ArrayPattern" ||
      node.init?.type !== "CallExpression" ||
      !STATE_HOOKS.has(calleeName(node.init) ?? "")
    ) {
      return [];
    }

    const [value, set] = node.id.elements;
    const reduces = calleeName(node.init) === "useReducer";

    return value?.type === "Identifier" && set?.type === "Identifier"
      ? [
          {
            value: value.name,
            set: set.name,
            initial: node.init.arguments[reduces ? 1 : 0] ?? null,
            reduces,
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

export function isBooleanState({ initial }: StateFlag): boolean {
  return initial?.type === "Literal" && typeof initial.value === "boolean";
}

const WRAPPERS = new Set<string>([
  "ChainExpression",
  "ParenthesizedExpression",
  "TSAsExpression",
  "TSNonNullExpression",
  "TSSatisfiesExpression",
]);

export function plain(node: Node): Node {
  return WRAPPERS.has(node.type) && "expression" in node && isNode(node.expression)
    ? plain(node.expression)
    : node;
}

function constantOf(context: Context, node: Node): ESTree.VariableDeclarator | null {
  const definition = variableOf(context, node)?.defs[0];

  return definition?.node.type === "VariableDeclarator" &&
    definition.parent?.type === "VariableDeclaration" &&
    definition.parent.kind === "const"
    ? definition.node
    : null;
}

export function valueOf(context: Context, node: Node): Node {
  let at = plain(node);

  for (let depth = 0; depth < DEPTH_MAX; depth++) {
    const constant = constantOf(context, at);

    if (constant?.id.type !== "Identifier" || constant.init === null) return at;

    at = plain(constant.init);
  }

  return at;
}

export function literalOf(
  context: Context,
  node: Node | null | undefined,
): string | number | bigint | boolean | RegExp | null | undefined {
  if (node === null || node === undefined) return undefined;

  const value = valueOf(context, node.type === "JSXExpressionContainer" ? node.expression : node);

  if (value.type === "Literal") return value.value;

  return value.type === "TemplateLiteral" && value.expressions.length === 0
    ? (value.quasis[0]?.value.cooked ?? undefined)
    : undefined;
}

function keyOf(context: Context, key: Node, computed: boolean): string | null {
  if (!computed && key.type === "Identifier") return key.name;

  const literal = literalOf(context, key);

  return typeof literal === "string" || typeof literal === "number" ? String(literal) : null;
}

function destructuredKey(context: Context, pattern: Node, name: string): string | null {
  if (pattern.type !== "ObjectPattern") return null;

  for (const property of pattern.properties) {
    if (property.type !== "Property") continue;

    const value =
      property.value.type === "AssignmentPattern" ? property.value.left : property.value;

    if (value.type === "Identifier" && value.name === name) {
      return keyOf(context, property.key, property.computed);
    }
  }

  return null;
}

export function pathOf(context: Context, node: Node, depth = 0): string | null {
  const at = plain(node);

  if (at.type === "ThisExpression") return "this";

  if (at.type === "MemberExpression") {
    const object = pathOf(context, at.object, depth);
    const key = keyOf(context, at.property, at.computed);

    return object === null || key === null ? null : `${object}.${key}`;
  }

  if (at.type !== "Identifier") return null;

  const constant = depth < DEPTH_MAX ? constantOf(context, at) : null;

  if (constant === null || constant.init === null) return at.name;

  const source = pathOf(context, constant.init, depth + 1);

  if (constant.id.type === "Identifier") return source ?? at.name;

  const key = destructuredKey(context, constant.id, at.name);

  return source === null || key === null ? at.name : `${source}.${key}`;
}

export function globalPathOf(context: Context, node: Node): string {
  return (pathOf(context, node) ?? "")
    .replace(/^(?:(?:window|globalThis|self|document\.defaultView)\.)+/u, "")
    .replace(/^document\.location(?=\.|$)/u, "location");
}

export function spreadOut(context: Context, root: Node): ReadonlyArray<Node> {
  const found = new Set<Node>();
  const pending: Array<Node> = [root];

  for (let node = pending.pop(); node !== undefined; node = pending.pop()) {
    if (found.has(node)) continue;

    for (const each of nodesIn(context, node)) {
      found.add(each);

      const given = variableOf(context, each)?.defs[0]?.node;

      if (given?.type === "VariableDeclarator" && given.init && !found.has(given.init)) {
        pending.push(given.init);
      }
    }
  }

  return [...found];
}

export function mentions(context: Context, root: Node, name: string): boolean {
  return spreadOut(context, root).some((node) => node.type === "Identifier" && node.name === name);
}

export function reached(
  context: Context,
  roots: ReadonlyArray<Node>,
  options: Readonly<{ nested?: boolean }> = {},
): ReadonlyArray<Node> {
  const seen = new Set<Node>();
  const found: Array<Node> = [];
  const pending = [...roots];

  for (let next = pending.pop(); next !== undefined; next = pending.pop()) {
    const root = next.type === "Identifier" ? (functionOf(context, next) ?? next) : next;

    if (seen.has(root)) continue;

    seen.add(root);

    for (const node of nodesIn(context, root, options)) {
      found.push(node);

      if (node.type !== "CallExpression") continue;

      const called = [node.callee, ...node.arguments].flatMap((each) => {
        const known = each.type === "Identifier" ? functionOf(context, each) : null;

        return known === null ? [] : [known];
      });

      pending.push(...called);
    }
  }

  return found;
}

export function callsIn(context: Context, root: Node): ReadonlySet<string> {
  return new Set(
    nodesIn(context, root).flatMap((node) =>
      node.type === "CallExpression" && node.callee.type === "Identifier" ? [node.callee.name] : [],
    ),
  );
}

export function exits(statement: Node): boolean {
  const last = statement.type === "BlockStatement" ? statement.body.at(-1) : statement;

  return last?.type === "ReturnStatement" || last?.type === "ThrowStatement";
}

export function cleanupOf(context: Context, effect: Node): FunctionNode | null {
  if (!isFunction(effect) || effect.body === null) return null;

  if (effect.body.type !== "BlockStatement") return functionOf(context, effect.body);

  for (const node of nodesIn(context, effect.body, { nested: false })) {
    const cleanup =
      node.type === "ReturnStatement" ? functionOf(context, node.argument ?? undefined) : null;

    if (cleanup !== null) return cleanup;
  }

  return null;
}

export function listenerOf(
  context: Context,
  node: ESTree.CallExpression,
  events: ReadonlyArray<string>,
): Node | null {
  const [event, listener] = node.arguments;
  const name = literalOf(context, event);

  return calleeName(node) === "addEventListener" &&
    typeof name === "string" &&
    events.includes(name)
    ? (listener ?? null)
    : null;
}

export function attributesOf(
  context: Context,
  element: ESTree.JSXOpeningElement,
): Readonly<{ given: ReadonlyMap<string, Node | null>; open: boolean }> {
  const given = new Map<string, Node | null>();
  let open = false;

  for (const attribute of element.attributes) {
    if (attribute.type === "JSXAttribute") {
      if (attribute.name.type === "JSXIdentifier") {
        given.set(attribute.name.name, attribute.value ?? null);
      }

      continue;
    }

    const spread = valueOf(context, attribute.argument);

    if (spread.type !== "ObjectExpression") {
      open = true;

      continue;
    }

    for (const property of spread.properties) {
      const key =
        property.type === "Property" ? keyOf(context, property.key, property.computed) : null;

      if (property.type === "Property" && key !== null) given.set(key, property.value);
      else open = true;
    }
  }

  return { given, open };
}
