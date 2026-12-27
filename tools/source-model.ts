import { posix } from "node:path";

import { parseSync } from "vite";
import type { ESTree } from "vite";

export type Node = ESTree.Node;

export type FunctionNode = ESTree.Function | ESTree.ArrowFunctionExpression;

interface Target {
  readonly path: string;
  readonly name: string;
}

export interface Module {
  readonly path: string;
  readonly text: string;
  readonly program: ESTree.Program;
  readonly imports: ReadonlyMap<string, Target>;
  readonly packaged: ReadonlyMap<string, string>;
  readonly exported: ReadonlyArray<Target & { readonly as: string }>;
  readonly held: ReadonlyMap<string, Node>;
}

export interface Placed<Kind extends Node = Node> {
  readonly module: Module;
  readonly node: Kind;
}

export type Named =
  | (Placed & { readonly kind: "value"; readonly name: string })
  | (Placed<FunctionNode> & { readonly kind: "parameter"; readonly name: string });

const EVERY_NAME = "*";

const MAX_HOPS = 6;

const MAX_SOURCES = 8;

const ADDS_TO_LIST = /^(?:push|unshift)$/u;

function isNode(value: unknown): value is Node {
  return (
    typeof value === "object" && value !== null && "type" in value && typeof value.type === "string"
  );
}

const childrenByNode = new WeakMap<Node, ReadonlyArray<Node>>();

export function childrenOf(node: Node): ReadonlyArray<Node> {
  const known = childrenByNode.get(node);

  if (known !== undefined) return known;

  const children = Object.values(node)
    .flat()
    .filter((value: unknown) => isNode(value));

  childrenByNode.set(node, children);

  return children;
}

export function unwrapped(node: Node): Node {
  return node.type === "TSAsExpression" ||
    node.type === "TSSatisfiesExpression" ||
    node.type === "TSNonNullExpression" ||
    node.type === "ParenthesizedExpression"
    ? unwrapped(node.expression)
    : node;
}

export function isFunction(node: Node | null | undefined): node is FunctionNode {
  return (
    node?.type === "FunctionDeclaration" ||
    node?.type === "FunctionExpression" ||
    node?.type === "ArrowFunctionExpression"
  );
}

export function keyName(key: Node): string | null {
  if (key.type === "Identifier") return key.name;

  return key.type === "Literal" ? String(key.value) : null;
}

export function memberName(node: Node): string | null {
  return node.type === "MemberExpression" && !node.computed && node.property.type === "Identifier"
    ? node.property.name
    : null;
}

export function propertyOf(node: Node | undefined, name: string): Node | null {
  const object = node === undefined ? null : unwrapped(node);

  if (object?.type !== "ObjectExpression") return null;

  for (const property of object.properties) {
    if (property.type === "Property" && keyName(property.key) === name) return property.value;
  }

  return null;
}

export function namesBound(pattern: Node | null): ReadonlyArray<string> {
  if (pattern === null) return [];

  if (pattern.type === "Identifier") return [pattern.name];

  if (pattern.type === "ObjectPattern") {
    return pattern.properties.flatMap((property) =>
      namesBound(property.type === "Property" ? property.value : property.argument),
    );
  }

  if (pattern.type === "ArrayPattern") {
    return pattern.elements.flatMap((element) => namesBound(element));
  }

  if (pattern.type === "AssignmentPattern") return namesBound(pattern.left);

  if (pattern.type === "RestElement") return namesBound(pattern.argument);

  return pattern.type === "TSParameterProperty" ? namesBound(pattern.parameter) : [];
}

function keyOf(pattern: Node, name: string): string | null {
  if (pattern.type !== "ObjectPattern") return null;

  for (const property of pattern.properties) {
    if (property.type === "Property") {
      const bound =
        property.value.type === "AssignmentPattern" ? property.value.left : property.value;

      if (bound.type === "Identifier" && bound.name === name) return keyName(property.key);
    }
  }

  return null;
}

export function resultsOf(callable: FunctionNode): ReadonlyArray<Node> {
  if (callable.body === null) return [];

  if (callable.body.type !== "BlockStatement") return [callable.body];

  const results: Array<Node> = [];

  const visit = (node: Node): void => {
    if (isFunction(node)) return;

    if (node.type === "ReturnStatement") {
      if (node.argument !== null) results.push(node.argument);
    } else {
      for (const child of childrenOf(node)) visit(child);
    }
  };

  visit(callable.body);

  return results;
}

function declaredBy(statement: Node): ReadonlyArray<readonly [name: string, node: Node]> {
  if (statement.type === "ExportNamedDeclaration") {
    return statement.declaration === null ? [] : declaredBy(statement.declaration);
  }

  if (statement.type === "FunctionDeclaration") {
    return statement.id === null ? [] : [[statement.id.name, statement]];
  }

  return statement.type === "VariableDeclaration"
    ? statement.declarations.flatMap((declarator) =>
        namesBound(declarator.id).map((name) => [name, declarator] as const),
      )
    : [];
}

function moduleOf(path: string, text: string): Module {
  const { program } = parseSync(path, text);
  const imports = new Map<string, Target>();
  const packaged = new Map<string, string>();
  const exported: Array<Target & { readonly as: string }> = [];
  const targetOf = (from: string, name: string): Target | null =>
    from.startsWith(".") ? { path: posix.join(posix.dirname(path), from), name } : null;

  for (const statement of program.body) {
    if (statement.type === "ImportDeclaration") {
      for (const specifier of statement.specifiers) {
        const name =
          specifier.type === "ImportSpecifier" ? keyName(specifier.imported) : EVERY_NAME;
        const target = targetOf(statement.source.value, name ?? "");

        if (target === null) packaged.set(specifier.local.name, name ?? "");
        else imports.set(specifier.local.name, target);
      }
    } else if (statement.type === "ExportAllDeclaration") {
      const target = targetOf(statement.source.value, EVERY_NAME);

      if (target !== null) exported.push({ ...target, as: EVERY_NAME });
    } else if (statement.type === "ExportNamedDeclaration") {
      for (const { local, exported: outside } of statement.specifiers) {
        const name = keyName(local) ?? "";
        const target =
          statement.source === null ? { path, name } : targetOf(statement.source.value, name);

        if (target !== null) exported.push({ ...target, as: keyName(outside) ?? "" });
      }
    }
  }

  return {
    path,
    text,
    program,
    imports,
    packaged,
    exported,
    held: new Map(program.body.flatMap((statement) => declaredBy(statement))),
  };
}

export class SourceModel {
  readonly modules: ReadonlyMap<string, Module>;
  private readonly parents = new WeakMap<Node, Node>();
  private readonly names = new Map<Node, Named | null>();
  private readonly pushed = new Map<Node, Array<Placed>>();
  private readonly placed = new Map<Node["type"], Array<Placed>>();
  private readonly assigned = new Map<Node, Array<Placed>>();
  private readonly called = new Map<Node, Array<Placed<ESTree.CallExpression>>>();

  constructor(texts: ReadonlyMap<string, string>) {
    this.modules = new Map(Array.from(texts, ([path, text]) => [path, moduleOf(path, text)]));

    for (const module of this.modules.values()) this.place(module, module.program);
  }

  private place(module: Module, node: Node): void {
    const placed = this.placed.get(node.type);

    if (placed === undefined) this.placed.set(node.type, [{ module, node }]);
    else placed.push({ module, node });

    for (const child of childrenOf(node)) {
      this.parents.set(child, node);
      this.place(module, child);
    }
  }

  nodesOf(type: Node["type"]): ReadonlyArray<Placed> {
    return this.placed.get(type) ?? [];
  }

  parentOf(node: Node): Node | null {
    return this.parents.get(node) ?? null;
  }

  functionAround(node: Node): FunctionNode | null {
    const parent = this.parentOf(node);

    if (parent === null || isFunction(parent)) return parent;

    return this.functionAround(parent);
  }

  exportedBy({ path, name }: Target, hops = 0): Named | null {
    const module = this.modules.get(path);

    if (module === undefined || hops > MAX_HOPS) return null;

    const node = module.held.get(name);

    if (node !== undefined) return { kind: "value", module, node, name };

    const imported = module.imports.get(name);

    if (imported !== undefined) return this.exportedBy(imported, hops + 1);

    for (const { path: from, name: held, as } of module.exported) {
      if (as === name || as === EVERY_NAME) {
        const found = this.exportedBy({ path: from, name: as === name ? held : name }, hops + 1);

        if (found !== null) return found;
      }
    }

    return null;
  }

  named(module: Module, node: Node): Named | null {
    if (node.type !== "Identifier") return null;

    const known = this.names.get(node);

    if (known !== undefined) return known;

    const found = this.nearest(module, node, node.name);

    this.names.set(node, found);

    return found;
  }

  private nearest(module: Module, node: Node, name: string): Named | null {
    for (let around = this.parentOf(node); around !== null; around = this.parentOf(around)) {
      if (around.type === "BlockStatement") {
        for (const statement of around.body) {
          const [, held] = declaredBy(statement).find(([each]) => each === name) ?? [];

          if (held !== undefined) return { kind: "value", module, node: held, name };
        }
      } else if (
        isFunction(around) &&
        around.params.some((parameter) => namesBound(parameter).includes(name))
      ) {
        return { kind: "parameter", module, node: around, name };
      }
    }

    return this.exportedBy({ path: module.path, name });
  }

  pushedOnto(module: Module, list: Node): ReadonlyArray<Placed> {
    if (this.pushed.size === 0) this.gatherPushed();

    const held = this.named(module, list);

    return held === null ? [] : (this.pushed.get(held.node) ?? []);
  }

  private gatherPushed(): void {
    for (const { module, node } of this.nodesOf("CallExpression")) {
      if (node.type !== "CallExpression" || node.callee.type !== "MemberExpression") continue;

      const held = this.named(module, node.callee.object);

      if (held === null || !ADDS_TO_LIST.test(memberName(node.callee) ?? "")) continue;

      const pushed = this.pushed.get(held.node) ?? [];

      for (const argument of node.arguments) pushed.push({ module, node: argument });

      this.pushed.set(held.node, pushed);
    }
  }

  assignedTo(module: Module, variable: Node): ReadonlyArray<Placed> {
    if (this.assigned.size === 0) {
      for (const { module: at, node } of this.nodesOf("AssignmentExpression")) {
        const held = node.type === "AssignmentExpression" ? this.named(at, node.left) : null;

        if (held === null || node.type !== "AssignmentExpression") continue;

        const values = this.assigned.get(held.node) ?? [];

        this.assigned.set(held.node, [...values, { module: at, node: node.right }]);
      }
    }

    const held = this.named(module, variable);

    return held?.kind === "value" ? (this.assigned.get(held.node) ?? []) : [];
  }

  callsOf(callable: Node): ReadonlyArray<Placed<ESTree.CallExpression>> {
    if (this.called.size === 0) {
      for (const { module, node } of this.nodesOf("CallExpression")) {
        const callee = node.type === "CallExpression" ? this.functionOf(module, node.callee) : null;

        if (callee === null || node.type !== "CallExpression") continue;

        const calls = this.called.get(callee.node) ?? [];

        this.called.set(callee.node, [...calls, { module, node }]);
      }
    }

    return this.called.get(callable) ?? [];
  }

  packageName(module: Module, node: Node, hops = 0): string | null {
    if (node.type === "MemberExpression") {
      const owner = this.packageName(module, node.object, hops + 1);

      return owner === EVERY_NAME ? memberName(node) : null;
    }

    if (node.type !== "Identifier" || hops > MAX_HOPS) return null;

    const held = this.named(module, node);

    if (held?.kind === "parameter") return null;

    if (held?.node.type === "VariableDeclarator") {
      if (held.node.init === null) return null;

      return held.node.id.type === "Identifier"
        ? this.packageName(held.module, unwrapped(held.node.init), hops + 1)
        : this.packageName(held.module, held.node.init, hops + 1) === EVERY_NAME
          ? keyOf(held.node.id, held.name)
          : null;
    }

    return held === null ? (module.packaged.get(node.name) ?? node.name) : null;
  }

  propertyAt(placed: Placed, name: string, hops = 0): Placed | null {
    const node = unwrapped(placed.node);

    if (hops > MAX_HOPS) return null;

    if (node.type === "ObjectExpression") {
      for (const property of node.properties.toReversed()) {
        if (property.type === "SpreadElement") {
          const spread = { module: placed.module, node: property.argument };
          const found = this.propertyAt(spread, name, hops + 1);

          if (found !== null) return found;
        } else if (keyName(property.key) === name) {
          return { module: placed.module, node: unwrapped(property.value) };
        }
      }

      return null;
    }

    const held = this.valueOf(placed.module, node, hops + 1);

    return held === null ? null : this.propertyAt(held, name, hops + 1);
  }

  private memberOf(module: Module, node: ESTree.MemberExpression, hops: number): Placed | null {
    const name = memberName(node);
    const { object } = node;

    if (name === null) return null;

    if (object.type === "ThisExpression") return this.methodOf(module, node, name);

    const whole = object.type === "Identifier" ? module.imports.get(object.name) : undefined;

    if (whole?.name === EVERY_NAME && this.named(module, object) === null) {
      const found = this.exportedBy({ path: whole.path, name });

      if (found?.node.type !== "VariableDeclarator") return found;

      return found.node.init === null || found.node.id.type !== "Identifier"
        ? null
        : { module: found.module, node: unwrapped(found.node.init) };
    }

    return this.propertyAt({ module, node: object }, name, hops + 1);
  }

  private methodOf(module: Module, node: Node, name: string): Placed | null {
    let around = this.parentOf(node);

    while (around !== null && around.type !== "ClassBody") around = this.parentOf(around);

    for (const member of around?.type === "ClassBody" ? around.body : []) {
      if (
        (member.type === "MethodDefinition" ||
          (member.type === "PropertyDefinition" && isFunction(member.value))) &&
        keyName(member.key) === name &&
        member.value !== null
      ) {
        return { module, node: member.value };
      }
    }

    return null;
  }

  valueOf(module: Module, wrapped: Node, hops = 0): Placed | null {
    const node = unwrapped(wrapped);

    if (hops > MAX_HOPS) return null;

    if (node.type === "MemberExpression") return this.memberOf(module, node, hops);

    const found = this.named(module, node);

    if (
      found?.kind !== "value" ||
      found.node.type !== "VariableDeclarator" ||
      found.node.init === null
    ) {
      return null;
    }

    const held = { module: found.module, node: unwrapped(found.node.init) };

    if (found.node.id.type === "Identifier") return held;

    const key = keyOf(found.node.id, found.name);

    return key === null ? null : this.propertyAt(held, key, hops + 1);
  }

  functionOf(module: Module, node: Node, hops = 0): Placed<FunctionNode> | null {
    const found = this.named(module, node);

    if (found?.kind === "value" && isFunction(found.node)) {
      return { module: found.module, node: found.node };
    }

    const value = hops > MAX_HOPS ? null : this.valueOf(module, node);

    if (value === null) return null;

    return isFunction(value.node)
      ? { module: value.module, node: value.node }
      : this.functionOf(value.module, value.node, hops + 1);
  }

  givenTo(owner: FunctionNode, name: string): ReadonlyArray<Placed | null> {
    const index = owner.params.findIndex((parameter) => namesBound(parameter).includes(name));
    const parameter = owner.params[index];

    if (parameter === undefined) return [];

    const pattern = parameter.type === "AssignmentPattern" ? parameter.left : parameter;
    const key = keyOf(pattern, name);

    return this.callsOf(owner).map(({ module, node }) => {
      const argument = node.arguments[index];

      if (argument === undefined) return null;

      return key === null
        ? { module, node: unwrapped(argument) }
        : this.propertyAt({ module, node: argument }, key);
    });
  }

  sourcesOf(placed: Placed, hops = 0, seen = new Set<Node>()): ReadonlyArray<Placed> {
    const { module } = placed;
    const node = unwrapped(placed.node);
    const next = (values: ReadonlyArray<Placed>): ReadonlyArray<Placed> =>
      values.flatMap((value) => this.sourcesOf(value, hops + 1, seen));
    const here = { module, node };

    if (seen.has(node) || hops > MAX_SOURCES) return [here];

    seen.add(node);

    if (node.type === "ConditionalExpression") {
      return next([node.consequent, node.alternate].map((each) => ({ module, node: each })));
    }

    if (node.type === "LogicalExpression") {
      return next([node.left, node.right].map((each) => ({ module, node: each })));
    }

    const value = this.valueOf(module, node);

    if (value !== null) return next([value, ...this.assignedTo(module, node)]);

    if (node.type === "CallExpression") {
      const maker = this.functionOf(module, node.callee);

      return maker === null
        ? [here]
        : next(resultsOf(maker.node).map((result) => ({ module: maker.module, node: result })));
    }

    const held = this.named(module, node);

    if (held?.kind === "parameter") {
      const given = this.givenTo(held.node, held.name).filter((each) => each !== null);

      return given.length === 0 ? [here] : next(given);
    }

    if (node.type === "MemberExpression" && memberName(node) !== null) {
      const owners = this.sourcesOf({ module, node: node.object }, hops + 1, seen);
      const found = owners.flatMap((owner) => this.propertyAt(owner, memberName(node) ?? "") ?? []);

      return found.length === 0 ? [here] : next(found);
    }

    return [here];
  }
}

export function lineOf({ module, node }: Placed): string {
  return `${module.path}:${String(module.text.slice(0, node.start).split("\n").length)}`;
}

export function textOf({ module, node }: Placed): string {
  return module.text.slice(node.start, node.end).replaceAll(/\s+/gu, " ");
}
