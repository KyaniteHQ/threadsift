import { posix } from "node:path";

import { parseSync } from "vite";
import type { ESTree } from "vite";

type Node = ESTree.Node;

export type Operation = "insert" | "update" | "delete";

export interface Write {
  readonly table: string;
  readonly operation: Operation;
  readonly columns: ReadonlyArray<string>;
  readonly path: string;
  readonly line: number;
}

export interface Unit {
  readonly name: string;
  readonly writes: Array<Write>;
  readonly uses: Set<string>;
  readonly methods: Set<string>;
  readonly takesStatements: boolean;
  composes: boolean;
  runs: boolean;
}

export interface WriteGraph {
  readonly tables: ReadonlyMap<string, ReadonlyArray<string>>;
  readonly read: ReadonlySet<string>;
  readonly units: ReadonlyMap<string, Unit>;
  readonly users: ReadonlyMap<string, ReadonlySet<string>>;
}

interface Module {
  readonly path: string;
  readonly text: string;
  readonly imports: Map<string, Target>;
  readonly exported: Array<Target & { readonly as: string }>;
  readonly held: Map<string, Node>;
}

interface Target {
  readonly path: string;
  readonly name: string;
}

export const ANY_COLUMN = "*";

const EVERY_NAME = "*";

const TABLE_MAKERS = /^(?:sqliteTable|declinedPairs)$/u;

const OPERATIONS: ReadonlySet<string> = new Set(["insert", "update", "delete"]);

const STATEMENTS = /\b(?:BatchItem|JobWrites)\b/u;

const MAX_DEPTH = 6;

function isNode(value: unknown): value is Node {
  return (
    typeof value === "object" && value !== null && "type" in value && typeof value.type === "string"
  );
}

function childrenOf(node: Node): ReadonlyArray<Node> {
  return Object.values(node)
    .flat()
    .filter((value: unknown) => isNode(value));
}

function unwrapped(node: Node): Node {
  return node.type === "TSAsExpression" ||
    node.type === "TSSatisfiesExpression" ||
    node.type === "TSNonNullExpression" ||
    node.type === "ParenthesizedExpression"
    ? unwrapped(node.expression)
    : node;
}

function isFunction(node: Node): node is ESTree.Function | ESTree.ArrowFunctionExpression {
  return (
    node.type === "FunctionDeclaration" ||
    node.type === "FunctionExpression" ||
    node.type === "ArrowFunctionExpression"
  );
}

function isTable(node: Node): node is ESTree.CallExpression {
  return (
    node.type === "CallExpression" &&
    node.callee.type === "Identifier" &&
    TABLE_MAKERS.test(node.callee.name)
  );
}

function memberName(node: Node): string | null {
  return node.type === "MemberExpression" && !node.computed && node.property.type === "Identifier"
    ? node.property.name
    : null;
}

function keyName(key: Node): string | null {
  if (key.type === "Identifier") return key.name;

  return key.type === "Literal" ? String(key.value) : null;
}

function declaredBy(statement: Node): ReadonlyArray<readonly [name: string, node: Node]> {
  if (statement.type === "ExportNamedDeclaration") {
    return statement.declaration === null ? [] : declaredBy(statement.declaration);
  }

  if (statement.type === "FunctionDeclaration" || statement.type === "ClassDeclaration") {
    return statement.id === null ? [] : [[statement.id.name, statement]];
  }

  return statement.type === "VariableDeclaration"
    ? statement.declarations.flatMap(({ id, init }) =>
        id.type === "Identifier" && init !== null ? [[id.name, unwrapped(init)] as const] : [],
      )
    : [];
}

function moduleOfText(path: string, text: string): Module {
  const module: Module = {
    path,
    text,
    imports: new Map(),
    exported: [],
    held: new Map(),
  };
  const pathOf = (specifier: string) => posix.join(posix.dirname(path), specifier);

  for (const statement of parseSync(path, text).program.body) {
    for (const [name, node] of declaredBy(statement)) module.held.set(name, node);

    if (statement.type === "ImportDeclaration" && statement.source.value.startsWith(".")) {
      for (const specifier of statement.specifiers) {
        if (specifier.type === "ImportSpecifier" && specifier.imported.type === "Identifier") {
          module.imports.set(specifier.local.name, {
            path: pathOf(statement.source.value),
            name: specifier.imported.name,
          });
        }
      }
    }

    if (statement.type === "ExportAllDeclaration") {
      module.exported.push({
        path: pathOf(statement.source.value),
        name: EVERY_NAME,
        as: EVERY_NAME,
      });
    }

    if (statement.type === "ExportNamedDeclaration" && statement.source !== null) {
      for (const { local, exported } of statement.specifiers) {
        if (local.type === "Identifier" && exported.type === "Identifier") {
          module.exported.push({
            path: pathOf(statement.source.value),
            name: local.name,
            as: exported.name,
          });
        }
      }
    }
  }

  return module;
}

class Reader {
  private readonly modules: ReadonlyMap<string, Module>;
  private readonly tables = new Map<string, ReadonlyArray<string>>();
  private readonly read = new Set<string>();
  private readonly units = new Map<string, Unit>();

  constructor(texts: ReadonlyMap<string, string>) {
    this.modules = new Map(Array.from(texts, ([path, text]) => [path, moduleOfText(path, text)]));
  }

  graph(): WriteGraph {
    const bodies: Array<readonly [module: Module, unit: Unit, body: Node]> = [];

    for (const module of this.modules.values()) {
      for (const [name, node] of module.held) {
        if (isTable(node)) this.tables.set(name, this.keysOf(module, node.arguments[1] ?? node));

        bodies.push(...this.unitsOf(module, name, node));
      }
    }

    for (const [module, unit, body] of bodies) this.visit(module, unit, body, null);

    this.markRunners();

    const users = new Map<string, Set<string>>();

    for (const [id, { uses }] of this.units) {
      for (const used of uses) {
        if (used !== id) users.set(used, (users.get(used) ?? new Set()).add(id));
      }
    }

    return { tables: this.tables, read: this.read, units: this.units, users };
  }

  private unitsOf(module: Module, name: string, node: Node) {
    const id = `${module.path}#${name}`;
    const whole = this.added(module, id, name, node);

    if (node.type !== "ObjectExpression") return [[module, whole, node] as const];

    return node.properties.map((property) => {
      const key = property.type === "Property" && !property.computed ? keyName(property.key) : null;

      if (property.type !== "Property" || key === null) return [module, whole, property] as const;

      const value = unwrapped(property.value);

      if (!isFunction(value)) return [module, whole, value] as const;

      const member = this.added(module, `${id}.${key}`, `${name}.${key}`, value);
      whole.uses.add(`${id}.${key}`);

      return [module, member, value] as const;
    });
  }

  private added(module: Module, id: string, name: string, node: Node): Unit {
    const header =
      isFunction(node) && node.body !== null ? module.text.slice(node.start, node.body.start) : "";
    const unit: Unit = {
      name,
      writes: [],
      uses: new Set(),
      methods: new Set(),
      takesStatements: STATEMENTS.test(header.slice(0, header.lastIndexOf(")"))),
      composes:
        isFunction(node) &&
        (node.async || header.slice(header.lastIndexOf("):")).includes("Promise<")),
      runs: false,
    };

    this.units.set(id, unit);

    return unit;
  }

  private markRunners(): void {
    const runners = new Set<string>();
    let found = -1;

    while (runners.size > found) {
      found = runners.size;

      for (const [id, unit] of this.units) {
        unit.runs ||= [...unit.uses].some((used) => runners.has(used));

        if (unit.runs && unit.takesStatements) runners.add(id);
      }
    }
  }

  private found({ path, name }: Target, seen: ReadonlySet<string> = new Set()): Target | null {
    const module = this.modules.get(path);
    const key = `${path}#${name}`;

    if (module === undefined || seen.has(key)) return null;

    if (module.held.has(name)) return { path, name };

    const next = new Set(seen).add(key);
    const imported = module.imports.get(name);

    if (imported !== undefined) return this.found(imported, next);

    for (const { path: from, name: held, as } of module.exported) {
      if (as === name || as === EVERY_NAME) {
        const target = this.found({ path: from, name: as === name ? held : name }, next);

        if (target !== null) return target;
      }
    }

    return null;
  }

  private nodeOf(module: Module, node: Node): readonly [Module, Node] | null {
    const target =
      node.type === "Identifier" ? this.found({ path: module.path, name: node.name }) : null;
    const holder = target === null ? undefined : this.modules.get(target.path);
    const held = holder?.held.get(target?.name ?? "");

    return holder === undefined || held === undefined ? null : [holder, held];
  }

  private tableOf(module: Module, node: Node | undefined): string | null {
    if (node?.type !== "Identifier") return null;

    const [, held] = this.nodeOf(module, node) ?? [];

    return held !== undefined && isTable(held)
      ? (this.found({ path: module.path, name: node.name })?.name ?? null)
      : null;
  }

  private returnedKeys(module: Module, node: Node, depth: number): ReadonlyArray<string> {
    if (node.type === "ReturnStatement") {
      return node.argument === null ? [] : this.keysOf(module, node.argument, depth);
    }

    return isFunction(node)
      ? []
      : childrenOf(node).flatMap((child) => this.returnedKeys(module, child, depth));
  }

  private keysOf(module: Module, wrapped: Node, depth = 0): ReadonlyArray<string> {
    const node = unwrapped(wrapped);
    const among = (nodes: ReadonlyArray<Node>, from = module) =>
      nodes.flatMap((each) => this.keysOf(from, each, depth + 1));

    if (depth > MAX_DEPTH) return [];

    if (node.type === "ObjectExpression") {
      return node.properties.flatMap((property) =>
        property.type === "Property" ? [keyName(property.key) ?? ""] : among([property.argument]),
      );
    }

    if (node.type === "ConditionalExpression") return among([node.consequent, node.alternate]);

    if (node.type === "LogicalExpression") return among([node.right]);

    if (node.type === "Identifier") {
      const [holder, held] = this.nodeOf(module, node) ?? [];

      return held === undefined ? [] : among([held], holder);
    }

    if (node.type === "MemberExpression") {
      const [holder, held] = this.nodeOf(module, node.object) ?? [];

      return held?.type === "ObjectExpression"
        ? among(
            held.properties.flatMap((property) =>
              property.type === "Property" ? [property.value] : [],
            ),
            holder,
          )
        : [];
    }

    if (node.type !== "CallExpression") return [];

    const [holder, held] = this.nodeOf(module, node.callee) ?? [];

    if (holder === undefined || held === undefined || !isFunction(held) || held.body === null) {
      return [];
    }

    return held.body.type === "BlockStatement"
      ? this.returnedKeys(holder, held.body, depth + 1)
      : among([held.body], holder);
  }

  private written(
    module: Module,
    unit: Unit,
    call: ESTree.CallExpression,
    set: Node | null,
  ): boolean {
    const operation = memberName(call.callee);
    const table = this.tableOf(module, call.arguments[0]);

    if (operation === null || table === null || !isOperation(operation)) return false;

    unit.writes.push({
      table,
      operation,
      columns: operation === "update" && set !== null ? this.keysOf(module, set) : [ANY_COLUMN],
      path: module.path,
      line: module.text.slice(0, call.start).split("\n").length,
    });

    return true;
  }

  private startsWrite(module: Module, node: Node): boolean {
    if (node.type !== "CallExpression" || node.callee.type !== "MemberExpression") return false;

    return (
      (OPERATIONS.has(memberName(node.callee) ?? "") &&
        this.tableOf(module, node.arguments[0]) !== null) ||
      this.startsWrite(module, node.callee.object)
    );
  }

  private visitCall(
    module: Module,
    unit: Unit,
    node: ESTree.CallExpression,
    set: Node | null,
  ): void {
    const method = memberName(node.callee);

    if (method !== null && node.callee.type === "MemberExpression") {
      const { object } = node.callee;
      const receiver = object.type === "Identifier" ? object.name : memberName(object);

      unit.methods.add(`${receiver ?? ""}.${method}`);
    }

    unit.runs ||= method === "batch";

    const isWrite = this.written(module, unit, node, set);
    const [first] = node.arguments;

    this.visit(module, unit, node.callee, method === "set" ? (first ?? null) : set);

    if (!isWrite) for (const argument of node.arguments) this.visit(module, unit, argument, null);
  }

  private use(module: Module, unit: Unit, name: string, member: string | null): boolean {
    const target = this.found({ path: module.path, name });

    if (target === null) return false;

    const id = `${target.path}#${target.name}`;
    const property = `${id}.${member ?? ""}`;

    unit.uses.add(this.units.has(property) ? property : id);

    return true;
  }

  private visit(module: Module, unit: Unit, node: Node, set: Node | null): void {
    if (node.type.startsWith("TS") && unwrapped(node) === node) return;

    if (node.type === "CallExpression") {
      this.visitCall(module, unit, node, set);

      return;
    }

    if (node.type === "Identifier") {
      this.use(module, unit, node.name, null);

      return;
    }

    if (node.type === "MemberExpression") {
      const { object, property, computed } = node;
      const table = this.tableOf(module, object);

      if (table !== null) this.read.add(`${table}.${memberName(node) ?? ""}`);

      if (object.type !== "Identifier" || !this.use(module, unit, object.name, memberName(node))) {
        this.visit(module, unit, object, set);
      }

      if (computed) this.visit(module, unit, property, null);

      return;
    }

    if (node.type === "Property") {
      if (node.computed) this.visit(module, unit, node.key, null);

      this.visit(module, unit, node.value, null);

      return;
    }

    if (node.type === "AwaitExpression") {
      unit.runs ||= this.startsWrite(module, unwrapped(node.argument));
    }

    for (const child of childrenOf(node)) this.visit(module, unit, child, null);
  }
}

function isOperation(name: string): name is Operation {
  return OPERATIONS.has(name);
}

export function writeGraph(texts: ReadonlyMap<string, string>): WriteGraph {
  return new Reader(texts).graph();
}
