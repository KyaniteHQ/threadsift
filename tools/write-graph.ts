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

export interface Call {
  readonly callee: string;
  readonly names: ReadonlySet<string>;
}

export interface Unit {
  readonly name: string;
  readonly writes: Array<Write>;
  readonly calls: Array<Call>;
  readonly mentions: Set<string>;
  readonly uses: Set<string>;
  readonly methods: Set<string>;
  readonly takesStatements: boolean;
  composes: boolean;
  runs: boolean;
}

export interface WriteGraph {
  readonly tables: ReadonlyMap<string, ReadonlyArray<string>>;
  readonly tableNames: ReadonlyMap<string, string>;
  readonly tablePlaces: ReadonlyMap<string, string>;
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
  readonly types: Map<string, Node>;
}

interface Target {
  readonly path: string;
  readonly name: string;
}

interface Place {
  readonly module: Module;
  readonly scope: Scope;
}

type Placed = readonly [place: Place, node: Node];

type Scope = Map<string, Placed | null>;

export const ANY_COLUMN = "*";

export const UNKNOWN_COLUMN = "?";

export function mayName(column: string, written: string): boolean {
  return written === UNKNOWN_COLUMN || written === column || maybeNames(column, written);
}

export function maybeNames(column: string, written: string): boolean {
  return written === `${column}${MAYBE}`;
}

const WRAPPER_TYPES = /^(?:Readonly|Partial|Required)$/u;

const MAYBE = "?";

const QUERIES = /\.(?:select|selectDistinct|where|values|set)$/u;

const EVERY_NAME = "*";

const TABLE_MAKERS = /^(?:sqliteTable|declinedPairs)$/u;

const OPERATIONS: ReadonlySet<string> = new Set(["insert", "update", "delete"]);

const RAW_WRITE =
  /\b(insert|update|delete)\s+(?:or\s+\w+\s+)?(?:into\s+|from\s+)?(?:"?(\w+)"?(?!\w)|$)/giu;

const STATEMENTS = /\b(?:BatchItem|JobWrites)\b/u;

const MAX_DEPTH = 12;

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

function boundNames(pattern: Node): ReadonlyArray<string> {
  if (pattern.type === "Identifier") return [pattern.name];
  if (pattern.type === "Property") return boundNames(pattern.value);
  if (pattern.type === "AssignmentPattern") return boundNames(pattern.left);
  if (pattern.type.startsWith("TS")) return [];

  return childrenOf(pattern).flatMap((child) => boundNames(child));
}

function localsIn(node: Node): ReadonlyArray<readonly [name: string, node: Node | null]> {
  if (isFunction(node)) {
    return node.type === "FunctionDeclaration" && node.id !== null ? [[node.id.name, node]] : [];
  }

  if (node.type === "VariableDeclaration") {
    return node.declarations.flatMap(({ id, init }) => [
      ...(id.type === "Identifier"
        ? [[id.name, node.kind === "const" && init !== null ? unwrapped(init) : null] as const]
        : boundNames(id).map((name) => [name, null] as const)),
      ...(init === null ? [] : localsIn(init)),
    ]);
  }

  return childrenOf(node).flatMap((child) => localsIn(child));
}

function lineOf({ text }: Module, start: number): number {
  return text.slice(0, start).split("\n").length;
}

function outside(module: Module): Place {
  return { module, scope: new Map() };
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
    types: new Map(),
  };
  const pathOf = (specifier: string) => posix.join(posix.dirname(path), specifier);

  for (const statement of parseSync(path, text).program.body) {
    for (const [name, node] of declaredBy(statement)) module.held.set(name, node);

    const declared =
      statement.type === "ExportNamedDeclaration" ? statement.declaration : statement;

    if (
      declared?.type === "TSInterfaceDeclaration" ||
      declared?.type === "TSTypeAliasDeclaration"
    ) {
      module.types.set(declared.id.name, declared);
    }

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
  private readonly tableNames = new Map<string, string>();
  private readonly tablePlaces = new Map<string, string>();
  private readonly units = new Map<string, Unit>();
  private readonly constants = new Map<string, ReadonlyArray<string>>();

  constructor(texts: ReadonlyMap<string, string>) {
    this.modules = new Map(Array.from(texts, ([path, text]) => [path, moduleOfText(path, text)]));
  }

  graph(): WriteGraph {
    const bodies: Array<readonly [module: Module, unit: Unit, body: Node]> = [];

    for (const module of this.modules.values()) {
      for (const [name, node] of module.held) {
        if (isTable(node)) {
          this.tableNames.set(String(keyName(node.arguments[0] ?? node)), name);
          this.tablePlaces.set(name, `${module.path}:${String(lineOf(module, node.start))}`);
          this.tables.set(
            name,
            this.keysOf(outside(module), node.arguments[1] ?? node).filter(
              (column) => column !== UNKNOWN_COLUMN,
            ),
          );
        }

        bodies.push(...this.unitsOf(module, name, node));
      }
    }

    for (const [module, unit, body] of bodies) {
      this.visit(outside(module), unit, body, null);
    }

    this.markRunners();

    const users = new Map<string, Set<string>>();

    for (const [id, { uses }] of this.units) {
      for (const used of uses) {
        if (used !== id) users.set(used, (users.get(used) ?? new Set()).add(id));
      }
    }

    return {
      tables: this.tables,
      tableNames: this.tableNames,
      tablePlaces: this.tablePlaces,
      read: this.queried(),
      units: this.units,
      users,
    };
  }

  private queried(): ReadonlySet<string> {
    const asked = new Set(
      [...this.units].flatMap(([id, { methods }]) =>
        [...methods].some((method) => QUERIES.test(method)) ? [id] : [],
      ),
    );
    const read = new Set<string>();

    for (const id of asked) {
      const unit = this.units.get(id);

      for (const used of unit?.uses ?? []) asked.add(used);
      for (const column of unit?.mentions ?? []) read.add(column);
    }

    return read;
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
      calls: [],
      mentions: new Set(),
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

  private found(
    { path, name }: Target,
    kind: "held" | "types" = "held",
    seen: ReadonlySet<string> = new Set(),
  ): Target | null {
    const module = this.modules.get(path);
    const key = `${path}#${name}`;

    if (module === undefined || seen.has(key)) return null;

    if (module[kind].has(name)) return { path, name };

    const next = new Set(seen).add(key);
    const imported = module.imports.get(name);

    if (imported !== undefined) return this.found(imported, kind, next);

    for (const { path: from, name: held, as } of module.exported) {
      if (as === name || as === EVERY_NAME) {
        const target = this.found({ path: from, name: as === name ? held : name }, kind, next);

        if (target !== null) return target;
      }
    }

    return null;
  }

  private inside(
    { module, scope }: Place,
    node: ESTree.Function | ESTree.ArrowFunctionExpression,
  ): Place {
    const within: Place = { module, scope: new Map(scope) };

    for (const param of node.params) this.bind(within, param);

    for (const [name, local] of node.body === null ? [] : localsIn(node.body)) {
      within.scope.set(name, local === null ? null : [within, local]);
    }

    return within;
  }

  private bind(within: Place, param: Node): void {
    const pattern = param.type === "AssignmentPattern" ? param.left : param;
    const annotation = "typeAnnotation" in pattern ? pattern.typeAnnotation : null;
    const type: Placed | null =
      isNode(annotation) && annotation.type === "TSTypeAnnotation"
        ? [within, annotation.typeAnnotation]
        : null;

    if (pattern.type === "Identifier") {
      within.scope.set(pattern.name, type);

      return;
    }

    for (const name of boundNames(pattern)) within.scope.set(name, null);

    if (pattern.type !== "ObjectPattern" || type === null) return;

    for (const part of pattern.properties) {
      if (part.type === "RestElement" && part.argument.type === "Identifier") {
        within.scope.set(part.argument.name, type);
      }

      if (part.type === "Property" && part.value.type === "Identifier") {
        const member = this.membersOf(...type).find(([key]) => key === keyName(part.key));

        within.scope.set(part.value.name, member?.[1] ?? null);
      }
    }
  }

  private typeNamed(place: Place, name: string): Placed | null {
    const target = this.found({ path: place.module.path, name }, "types");
    const holder = target === null ? undefined : this.modules.get(target.path);
    const held = holder?.types.get(target?.name ?? "");

    return holder === undefined || held === undefined ? null : [outside(holder), held];
  }

  private membersOf(
    place: Place,
    node: Node,
    depth = 0,
  ): ReadonlyArray<readonly [name: string, type: Placed | null]> {
    const among = (nodes: ReadonlyArray<Node>) =>
      nodes.flatMap((each) => this.membersOf(place, each, depth + 1));

    if (depth > MAX_DEPTH) return [[UNKNOWN_COLUMN, null]];
    if (node.type === "TSNullKeyword" || node.type === "TSUndefinedKeyword") return [];

    if (node.type === "TSIntersectionType" || node.type === "TSUnionType") return among(node.types);

    if (node.type === "TSParenthesizedType" || node.type === "TSTypeAliasDeclaration") {
      return among([node.typeAnnotation]);
    }

    if (node.type === "TSTypeLiteral") return among(node.members);

    if (node.type === "TSInterfaceDeclaration") {
      return [
        ...node.extends.flatMap(({ expression, typeArguments }) =>
          this.referenced(place, expression, typeArguments?.params ?? [], depth),
        ),
        ...among(node.body.body),
      ];
    }

    if (node.type === "TSPropertySignature") {
      const name = node.computed ? null : keyName(node.key);
      const type = node.typeAnnotation?.typeAnnotation;

      return [[name ?? UNKNOWN_COLUMN, type === undefined ? null : [place, type]]];
    }

    return node.type === "TSTypeReference"
      ? this.referenced(place, node.typeName, node.typeArguments?.params ?? [], depth)
      : [[UNKNOWN_COLUMN, null]];
  }

  private referenced(
    place: Place,
    named: Node,
    [first, second]: ReadonlyArray<Node>,
    depth: number,
  ): ReadonlyArray<readonly [name: string, type: Placed | null]> {
    const name = named.type === "Identifier" ? named.name : "";

    if (first !== undefined && WRAPPER_TYPES.test(name)) {
      return this.membersOf(place, first, depth + 1);
    }

    if (first !== undefined && second !== undefined && name === "Pick") {
      const picked = second.type === "TSUnionType" ? second.types : [second];

      return picked.map((each) =>
        each.type === "TSLiteralType" && each.literal.type === "Literal"
          ? ([String(each.literal.value), null] as const)
          : ([UNKNOWN_COLUMN, null] as const),
      );
    }

    const [holder, held] = (first === undefined ? this.typeNamed(place, name) : null) ?? [];

    return holder === undefined || held === undefined
      ? [[UNKNOWN_COLUMN, null]]
      : this.membersOf(holder, held, depth + 1);
  }

  private nodeOf(place: Place, node: Node): Placed | null {
    if (node.type !== "Identifier") return null;

    const local = place.scope.get(node.name);

    if (local !== undefined) return local;

    const target = this.found({ path: place.module.path, name: node.name });
    const holder = target === null ? undefined : this.modules.get(target.path);
    const held = holder?.held.get(target?.name ?? "");

    return holder === undefined || held === undefined ? null : [outside(holder), held];
  }

  private tableOf(place: Place, node: Node | undefined): string | null {
    if (node?.type !== "Identifier" || place.scope.has(node.name)) return null;

    const [, held] = this.nodeOf(place, node) ?? [];

    return held !== undefined && isTable(held)
      ? (this.found({ path: place.module.path, name: node.name })?.name ?? null)
      : null;
  }

  private returnedKeys(place: Place, node: Node, depth: number): ReadonlyArray<string> {
    if (node.type === "ReturnStatement") {
      return node.argument === null ? [] : this.keysOf(place, node.argument, depth);
    }

    return isFunction(node)
      ? []
      : childrenOf(node).flatMap((child) => this.returnedKeys(place, child, depth));
  }

  private memberKeys(
    place: Place,
    node: ESTree.MemberExpression,
    depth: number,
  ): ReadonlyArray<string> {
    const [holder, held] = this.nodeOf(place, node.object) ?? [];

    if (holder === undefined || held?.type !== "ObjectExpression") return [UNKNOWN_COLUMN];

    const name = memberName(node);
    const chosen = held.properties.filter(
      (property) =>
        property.type === "Property" && (name === null || keyName(property.key) === name),
    );

    return chosen.length === 0
      ? [UNKNOWN_COLUMN]
      : chosen.flatMap((property) =>
          property.type === "Property" ? this.keysOf(holder, property.value, depth + 1) : [],
        );
  }

  private callKeys(place: Place, callee: Node, depth: number): ReadonlyArray<string> {
    const [holder, held] = this.nodeOf(place, callee) ?? [];

    if (holder === undefined || held === undefined || !isFunction(held) || held.body === null) {
      return [UNKNOWN_COLUMN];
    }

    const within = this.inside(holder, held);

    return held.body.type === "BlockStatement"
      ? this.returnedKeys(within, held.body, depth + 1)
      : this.keysOf(within, held.body, depth + 1);
  }

  private namedKeys(
    place: Place,
    node: Extract<Node, { type: "Identifier" }>,
    depth: number,
  ): ReadonlyArray<string> {
    const [holder, held] = this.nodeOf(place, node) ?? [];

    if (holder !== undefined && held !== undefined) return this.keysOf(holder, held, depth + 1);

    return node.name === "undefined" ? [] : [UNKNOWN_COLUMN];
  }

  private keysOf(place: Place, wrapped: Node, depth = 0): ReadonlyArray<string> {
    const node = unwrapped(wrapped);
    const among = (...nodes: ReadonlyArray<Node>) =>
      nodes.flatMap((each) => this.keysOf(place, each, depth + 1));

    if (depth > MAX_DEPTH) return [UNKNOWN_COLUMN];

    if (node.type.startsWith("TS")) {
      return this.membersOf(place, node, depth).map(([name]) =>
        name === UNKNOWN_COLUMN ? name : `${name}${MAYBE}`,
      );
    }

    if (node.type === "ObjectExpression") {
      return node.properties.flatMap((property) =>
        property.type === "Property"
          ? [(property.computed ? null : keyName(property.key)) ?? UNKNOWN_COLUMN]
          : among(property.argument),
      );
    }

    if (node.type === "ConditionalExpression") return among(node.consequent, node.alternate);

    if (node.type === "LogicalExpression") {
      return node.operator === "&&" ? among(node.right) : among(node.left, node.right);
    }

    if (node.type === "Literal") return [];
    if (node.type === "MemberExpression") return this.memberKeys(place, node, depth);
    if (node.type === "CallExpression") return this.callKeys(place, node.callee, depth);
    if (node.type === "Identifier") return this.namedKeys(place, node, depth);

    return [UNKNOWN_COLUMN];
  }

  private written(
    place: Place,
    unit: Unit,
    call: ESTree.CallExpression,
    set: Node | null,
  ): boolean {
    const operation = memberName(call.callee);
    const table = this.tableOf(place, call.arguments[0]);

    if (operation === null || table === null || !isOperation(operation)) return false;

    unit.writes.push({
      table,
      operation,
      columns: operation === "update" && set !== null ? this.keysOf(place, set) : [ANY_COLUMN],
      path: place.module.path,
      line: lineOf(place.module, call.start),
    });

    return true;
  }

  private writtenRaw(place: Place, unit: Unit, { tag, quasi }: ESTree.TaggedTemplateExpression) {
    if (tag.type !== "Identifier" || tag.name !== "sql") return;

    for (const [index, { value, start }] of quasi.quasis.entries()) {
      for (const [, verb = "", name] of value.raw.matchAll(RAW_WRITE)) {
        const operation = verb.toLowerCase();
        const table =
          name === undefined
            ? this.tableOf(place, quasi.expressions[index])
            : (this.tableNames.get(name) ?? null);

        if (table === null || !isOperation(operation)) continue;

        unit.writes.push({
          table,
          operation,
          columns: [operation === "update" ? UNKNOWN_COLUMN : ANY_COLUMN],
          path: place.module.path,
          line: lineOf(place.module, start),
        });
      }
    }
  }

  private startsWrite(place: Place, node: Node): boolean {
    if (node.type !== "CallExpression" || node.callee.type !== "MemberExpression") return false;

    return (
      (OPERATIONS.has(memberName(node.callee) ?? "") &&
        this.tableOf(place, node.arguments[0]) !== null) ||
      this.startsWrite(place, node.callee.object)
    );
  }

  private constantNames(target: Target | null): ReadonlyArray<string> {
    if (target === null) return [];

    const id = `${target.path}#${target.name}`;
    const known = this.constants.get(id);

    if (known !== undefined) return known;

    this.constants.set(id, [target.name]);

    const module = this.modules.get(target.path);
    const held = module?.held.get(target.name);
    const names =
      module === undefined ||
      held === undefined ||
      isTable(held) ||
      isFunction(held) ||
      held.type === "ClassDeclaration"
        ? [target.name]
        : [...new Set([target.name, ...this.namesIn(outside(module), held)])];

    this.constants.set(id, names);

    return names;
  }

  private namesIn(place: Place, node: Node, depth = 0): ReadonlyArray<string> {
    if (node.type === "Literal") return typeof node.value === "string" ? [node.value] : [];
    if (node.type === "Property") return this.namesIn(place, node.value, depth);
    if (node.type === "MemberExpression") return this.namesIn(place, node.object, depth);

    if (node.type === "Identifier") {
      const local = place.scope.get(node.name);

      if (local !== undefined) {
        return local === null || depth > MAX_DEPTH ? [] : this.namesIn(...local, depth + 1);
      }

      return this.constantNames(this.found({ path: place.module.path, name: node.name }));
    }

    return childrenOf(node).flatMap((child) => this.namesIn(place, child, depth));
  }

  private visitCall(place: Place, unit: Unit, node: ESTree.CallExpression, set: Node | null): void {
    const method = memberName(node.callee);

    if (method !== null && node.callee.type === "MemberExpression") {
      const { object } = node.callee;
      const receiver = object.type === "Identifier" ? object.name : memberName(object);

      unit.methods.add(`${receiver ?? ""}.${method}`);
    }

    if (node.callee.type === "Identifier" && !place.scope.has(node.callee.name)) {
      const target = this.found({ path: place.module.path, name: node.callee.name });

      if (target !== null) {
        unit.calls.push({
          callee: `${target.path}#${target.name}`,
          names: new Set(node.arguments.flatMap((argument) => this.namesIn(place, argument))),
        });
      }
    }

    unit.runs ||= method === "batch";

    const isWrite = this.written(place, unit, node, set);
    const [first] = node.arguments;

    this.visit(place, unit, node.callee, method === "set" ? (first ?? null) : set);

    if (!isWrite) for (const argument of node.arguments) this.visit(place, unit, argument, null);
  }

  private use({ module, scope }: Place, unit: Unit, name: string, member: string | null): boolean {
    const target = scope.has(name) ? null : this.found({ path: module.path, name });

    if (target === null) return false;

    const id = `${target.path}#${target.name}`;
    const property = `${id}.${member ?? ""}`;

    unit.uses.add(this.units.has(property) ? property : id);

    return true;
  }

  private visitMember(
    place: Place,
    unit: Unit,
    node: ESTree.MemberExpression,
    set: Node | null,
  ): void {
    const { object, property, computed } = node;
    const table = this.tableOf(place, object);

    if (table !== null) unit.mentions.add(`${table}.${memberName(node) ?? ""}`);

    if (object.type !== "Identifier" || !this.use(place, unit, object.name, memberName(node))) {
      this.visit(place, unit, object, set);
    }

    if (computed) this.visit(place, unit, property, null);
  }

  private visit(place: Place, unit: Unit, node: Node, set: Node | null): void {
    if (node.type.startsWith("TS") && unwrapped(node) === node) return;

    if (node.type === "CallExpression") {
      this.visitCall(place, unit, node, set);

      return;
    }

    if (node.type === "Identifier") {
      this.use(place, unit, node.name, null);

      return;
    }

    if (node.type === "MemberExpression") {
      this.visitMember(place, unit, node, set);

      return;
    }

    if (node.type === "Property") {
      if (node.computed) this.visit(place, unit, node.key, null);

      this.visit(place, unit, node.value, null);

      return;
    }

    if (node.type === "TaggedTemplateExpression") this.writtenRaw(place, unit, node);

    if (node.type === "AwaitExpression") {
      unit.runs ||= this.startsWrite(place, unwrapped(node.argument));
    }

    const within = isFunction(node) ? this.inside(place, node) : place;

    for (const child of childrenOf(node)) this.visit(within, unit, child, null);
  }
}

function isOperation(name: string): name is Operation {
  return OPERATIONS.has(name);
}

export function writeGraph(texts: ReadonlyMap<string, string>): WriteGraph {
  return new Reader(texts).graph();
}
