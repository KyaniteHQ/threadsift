import type { ESTree } from "vite";

import {
  childrenOf,
  isFunction,
  keyName,
  lineOf,
  memberName,
  namesBound,
  propertyOf,
  resultsOf,
  textOf,
  unwrapped,
} from "./source-model.ts";
import type { FunctionNode, Module, Node, Placed, SourceModel } from "./source-model.ts";

export interface Table {
  readonly name: string;
  readonly variable: string;
  readonly keys: ReadonlyArray<ReadonlyArray<string>>;
}

interface Step extends Placed<ESTree.CallExpression> {
  readonly name: string;
}

export interface Write extends Placed<ESTree.CallExpression> {
  readonly operation: "insert" | "update" | "delete";
  readonly table: Table | null;
  readonly steps: ReadonlyArray<Step>;
  readonly excused: boolean;
}

interface Slot {
  readonly owner: FunctionNode;
  readonly key: string;
}

export interface Elements {
  readonly writes: Array<Write>;
  readonly slots: Array<Slot>;
  readonly awaited: Array<Node>;
}

export const GUARDS = "guards";

const MARKER = "evenIfOvertaken";

const STATEMENT_STEP =
  /^(?:where|returning|onConflict\w+|set|values|select|from|orderBy|limit|catch|then|finally)$/u;

const STARTS_STATEMENT = /^(?:run|execute|then|catch|finally)$/u;

const DATABASE = /^(?:db|tx|store|database)$/u;

const LIST_STEP = /^(?:filter|toReversed|concat|flat|slice)$/u;

const COLUMN_KEY = /\.(?:primaryKey|unique)\(/u;

const TABLE_KEY =
  /(?:primaryKey\(\{\s*columns:\s*\[(?<primary>[^\]]*)\]|unique(?:Index)?\([^)]*\)\s*\.on\((?<unique>[^)]*)\))/gu;

const MAX_DEPTH = 6;

function isDatabase(node: Node): boolean {
  return (
    DATABASE.test(node.type === "Identifier" ? node.name : "") ||
    DATABASE.test(memberName(node) ?? "")
  );
}

function chainOf(module: Module, wrapped: Node): { root: Node; steps: ReadonlyArray<Step> } {
  const node = unwrapped(wrapped);

  if (node.type !== "CallExpression" || node.callee.type !== "MemberExpression") {
    return { root: node, steps: [] };
  }

  const { root, steps } = chainOf(module, node.callee.object);

  return { root, steps: [...steps, { module, node, name: memberName(node.callee) ?? "" }] };
}

export function constantCondition(wrapped: Node): boolean {
  const node = unwrapped(wrapped);

  return (
    node.type === "TaggedTemplateExpression" &&
    node.quasi.expressions.length === 0 &&
    /^\s*(?:1|true)\s*$/u.test(node.quasi.quasis[0]?.value.raw ?? "")
  );
}

export function sqlAround(
  node: ESTree.TaggedTemplateExpression,
): ReadonlyArray<{ readonly value: Node; readonly before: string; readonly after: string }> {
  return node.quasi.expressions.map((value, index) => ({
    value,
    before: node.quasi.quasis[index]?.value.raw ?? "",
    after: node.quasi.quasis[index + 1]?.value.raw ?? "",
  }));
}

export function finding(at: Placed, problem: string): string {
  return `${lineOf(at)}: ${problem} (${textOf(at).slice(0, 100)})`;
}

export function step(write: Write, name: string): (Placed & { readonly value: Node }) | null {
  const found = write.steps.findLast((each) => each.name === name);
  const [value] = found?.node.arguments ?? [];

  return found === undefined || value === undefined
    ? null
    : { module: found.module, node: found.node, value };
}

export function has(write: Write, name: string): boolean {
  return write.steps.some((each) => each.name === name);
}

export function calleeName(node: ESTree.CallExpression): string | null {
  return node.callee.type === "Identifier" ? node.callee.name : memberName(node.callee);
}

export class SourceWrites {
  readonly source: SourceModel;
  private readonly tables = new Map<Node, Table | null>();
  private readonly running = new Map<Node, boolean>();
  private readonly doors = new Map<Node, Map<string, boolean>>();
  private readonly made = new Map<Node, Write | null>();
  private readonly gathered = new Map<Node, Elements>();
  private readonly marker: Node | null;

  constructor(source: SourceModel) {
    this.source = source;
    this.marker = this.findMarker();
    this.findDoors();
  }

  private findMarker(): Node | null {
    for (const { module, node } of this.source.nodesOf("CallExpression")) {
      const [table] = node.type === "CallExpression" ? node.arguments : [];

      if (memberName(node.type === "CallExpression" ? node.callee : node) !== "insert") continue;

      if (this.tableOf(module, table)?.name === GUARDS) return module.held.get(MARKER) ?? null;
    }

    return null;
  }

  absent(): ReadonlyArray<string> {
    return [
      ...(this.marker === null ? [`${MARKER}() beside the insert into the table ${GUARDS}`] : []),
      ...(Array.from(this.doors.values()).some((slots) => [...slots.values()].every(Boolean))
        ? []
        : ["a function that puts writes behind a guard"]),
    ];
  }

  knows(name: string): boolean {
    return Array.from(this.tables.values()).some((table) => table?.name === name);
  }

  private tableCall(module: Module, node: Node): Placed<ESTree.CallExpression> | null {
    if (node.type !== "CallExpression" || node.callee.type !== "Identifier") return null;

    if (node.callee.name === "sqliteTable") return { module, node };

    const maker = this.source.functionOf(module, node.callee);
    const [made, ...rest] = maker === null ? [] : resultsOf(maker.node);

    return maker === null || made === undefined || rest.length > 0
      ? null
      : this.tableCall(maker.module, unwrapped(made));
  }

  private declaredTable(module: Module, node: Node, variable: string): Table | null {
    const known = this.tables.get(node);

    if (known !== undefined) return known;

    const call = this.tableCall(module, node);

    if (call === null) {
      this.tables.set(node, null);

      return null;
    }

    const [, columns, extra] = call.node.arguments;
    const [outside] = node.type === "CallExpression" ? node.arguments : [];
    const keys: Array<ReadonlyArray<string>> = [];

    if (columns?.type === "ObjectExpression") {
      for (const property of columns.properties) {
        if (
          property.type === "Property" &&
          COLUMN_KEY.test(textOf({ module: call.module, node: property.value }))
        ) {
          keys.push([keyName(property.key) ?? ""]);
        }
      }
    }

    if (extra !== undefined) {
      const text = textOf({ module: call.module, node: extra });

      for (const { groups } of text.matchAll(TABLE_KEY)) {
        const listed = groups?.["primary"] ?? groups?.["unique"] ?? "";

        keys.push(Array.from(listed.matchAll(/\w+\.(?<column>\w+)/gu), (each) => each[1] ?? ""));
      }
    }

    const table = {
      name: outside?.type === "Literal" ? String(outside.value) : variable,
      variable,
      keys,
    };

    this.tables.set(node, table);

    return table;
  }

  tableOf(module: Module, wrapped: Node | undefined, depth = 0): Table | null {
    const node = wrapped === undefined ? null : unwrapped(wrapped);

    if (node === null || depth > MAX_DEPTH) return null;

    const value = this.source.valueOf(module, node);
    const found = value === null ? null : this.source.named(module, node);

    if (value === null || found === null) return null;

    return (
      this.declaredTable(value.module, value.node, found.name) ??
      this.tableOf(value.module, value.node, depth + 1)
    );
  }

  columnOf(module: Module, wrapped: Node): { table: Table; column: string } | null {
    const node = unwrapped(wrapped);
    const column = memberName(node);
    const table =
      node.type === "MemberExpression" && column !== null
        ? this.tableOf(module, node.object)
        : null;

    return table === null || column === null ? null : { table, column };
  }

  runs({ module, node }: Placed<FunctionNode>): boolean {
    const known = this.running.get(node);

    if (known !== undefined) return known;

    this.running.set(node, false);

    const promised =
      node.returnType !== null &&
      node.returnType !== undefined &&
      /^:\s*Promise</u.test(textOf({ module, node: node.returnType }));
    const answer =
      node.async || promised || resultsOf(node).some((result) => this.starts(module, result));

    this.running.set(node, answer);

    return answer;
  }

  private starts(module: Module, node: Node): boolean {
    if (isFunction(node)) return false;

    if (node.type === "CallExpression") {
      if (memberName(node.callee) === "batch") return true;

      if (STARTS_STATEMENT.test(memberName(node.callee) ?? "")) {
        return this.writeOf(module, node) !== null;
      }

      const callee = this.source.functionOf(module, node.callee);

      if (callee !== null && this.runs(callee)) return true;
    }

    return childrenOf(node).some((child) => this.starts(module, child));
  }

  changedColumns(write: Write): (Placed & { readonly node: ESTree.ObjectExpression }) | null {
    const replaced = step(write, "onConflictDoUpdate");
    const set = step(write, "set");
    const module = (replaced ?? set)?.module;
    const value = replaced === null ? set?.value : propertyOf(replaced.value, "set");

    if (module === undefined || value === undefined || value === null) return null;

    return this.objectAt(module, value);
  }

  private objectAt(
    module: Module,
    wrapped: Node,
    depth = 0,
  ): (Placed & { readonly node: ESTree.ObjectExpression }) | null {
    const node = unwrapped(wrapped);

    if (node.type === "ObjectExpression") return { module, node };

    if (depth > MAX_DEPTH) return null;

    const held = this.source.valueOf(module, node);

    if (held !== null) return this.objectAt(held.module, held.node, depth + 1);

    const maker =
      node.type === "CallExpression" ? this.source.functionOf(module, node.callee) : null;
    const [made, ...others] = maker === null ? [] : resultsOf(maker.node);

    return maker === null || made === undefined || others.length > 0
      ? null
      : this.objectAt(maker.module, made, depth + 1);
  }

  isMarked(module: Module, call: ESTree.CallExpression): boolean {
    return (
      this.marker !== null && this.source.functionOf(module, call.callee)?.node === this.marker
    );
  }

  passedOn(module: Module, node: ESTree.CallExpression): Node | null {
    const callee = this.source.functionOf(module, node.callee);
    const [result, ...rest] = callee === null ? [] : resultsOf(callee.node);
    const index =
      callee === null || result?.type !== "Identifier" || rest.length > 0
        ? -1
        : callee.node.params.findIndex(
            (parameter) => parameter.type === "Identifier" && parameter.name === result.name,
          );

    return node.arguments[index] ?? null;
  }

  writeOf(module: Module, wrapped: Node): Write | null {
    const node = unwrapped(wrapped);

    if (node.type !== "CallExpression" && node.type !== "Identifier") return null;

    const known = this.made.get(node);

    if (known !== undefined) return known;

    this.made.set(node, null);

    const write = this.writeAt(module, node);

    this.made.set(node, write);

    return write;
  }

  private writeAt(module: Module, node: Node): Write | null {
    const { root, steps } = chainOf(module, node);
    const [first, ...rest] = steps;

    if (first === undefined && root.type === "Identifier") {
      const value = this.source.valueOf(module, root);

      return value === null || isFunction(value.node)
        ? null
        : this.writeOf(value.module, value.node);
    }

    if (root.type === "CallExpression") {
      const passed = this.passedOn(module, root);
      const held = passed === null ? null : this.writeOf(module, passed);

      if (held !== null) {
        const excused = held.excused || this.isMarked(module, root);

        return { ...held, steps: [...held.steps, ...steps], excused };
      }

      const builder = this.source.functionOf(module, root.callee);
      const results = builder === null || this.runs(builder) ? [] : resultsOf(builder.node);
      const [result] = results;
      const made =
        builder === null || result === undefined || results.length > 1
          ? null
          : this.writeOf(builder.module, result);

      return made === null ? null : { ...made, steps: [...made.steps, ...steps] };
    }

    if (first === undefined) return null;

    if (root.type === "Identifier" && !isDatabase(root) && STATEMENT_STEP.test(first.name)) {
      const made = this.writeOf(module, root);

      return made === null ? null : { ...made, steps: [...made.steps, ...steps] };
    }

    if (
      (first.name !== "insert" && first.name !== "update" && first.name !== "delete") ||
      first.node.arguments.length !== 1
    ) {
      return null;
    }

    const table = this.tableOf(module, first.node.arguments[0]);

    return table === null && !isDatabase(root)
      ? null
      : { module, node: first.node, operation: first.name, table, steps: rest, excused: false };
  }

  private slotOf(owner: FunctionNode, name: string, member: string | null): Slot | null {
    for (const [index, parameter] of owner.params.entries()) {
      const pattern = parameter.type === "AssignmentPattern" ? parameter.left : parameter;

      if (pattern.type === "Identifier" && pattern.name === name) {
        return { owner, key: member === null ? String(index) : `${String(index)}.${member}` };
      }

      if (pattern.type === "ObjectPattern" && member === null) {
        for (const property of pattern.properties) {
          if (property.type === "Property" && namesBound(property.value).includes(name)) {
            return { owner, key: `${String(index)}.${keyName(property.key) ?? ""}` };
          }
        }
      }
    }

    return null;
  }

  private argumentAt(call: ESTree.CallExpression, key: string): Node | null {
    const [index = "", member] = key.split(".");
    const argument = call.arguments[Number(index)];

    if (argument === undefined) return null;

    return member === undefined ? argument : propertyOf(argument, member);
  }

  elementsOf({ module, node }: Placed): Elements {
    const known = this.gathered.get(node);

    if (known !== undefined) return known;

    const found: Elements = { writes: [], slots: [], awaited: [] };

    this.gathered.set(node, found);

    this.gather({ module, node }, found, new Set());

    return found;
  }

  private gather({ module, node: wrapped }: Placed, found: Elements, seen: Set<Node>): void {
    const node = unwrapped(wrapped);

    if (seen.has(node)) return;

    seen.add(node);

    const each = (nodes: ReadonlyArray<Node | null>, from = module): void => {
      for (const next of nodes) {
        if (next !== null) this.gather({ module: from, node: next }, found, seen);
      }
    };
    const slot = (made: Slot | null): void => {
      if (made !== null) found.slots.push(made);
    };

    if (node.type === "ArrayExpression") each(node.elements);
    else if (node.type === "SpreadElement") each([node.argument]);
    else if (node.type === "ConditionalExpression") each([node.consequent, node.alternate]);
    else if (node.type === "LogicalExpression") each([node.left, node.right]);
    else if (isFunction(node)) each(resultsOf(node));
    else if (node.type === "Identifier") {
      const held = this.source.named(module, node);

      if (held?.kind === "parameter") slot(this.slotOf(held.node, node.name, null));
      else if (held?.node.type === "VariableDeclarator") {
        if (held.node.init?.type === "AwaitExpression") found.awaited.push(node);
        else each([held.node.init], held.module);

        for (const added of this.source.pushedOnto(module, node)) {
          this.gather(added, found, seen);
        }
      }
    } else if (node.type === "MemberExpression") {
      const member = memberName(node);
      const held = this.source.named(module, node.object);

      if (held?.kind === "parameter" && member !== null) {
        slot(this.slotOf(held.node, held.name, member));
      } else if (held?.node.type === "VariableDeclarator" && member !== null) {
        each([propertyOf(held.node.init ?? undefined, member)], held.module);
      }
    } else if (node.type === "CallExpression") {
      this.gatherCall(module, node, { found, seen, each });
    }
  }

  private gatherCall(
    module: Module,
    node: ESTree.CallExpression,
    {
      found,
      seen,
      each,
    }: {
      found: Elements;
      seen: Set<Node>;
      each: (nodes: ReadonlyArray<Node | null>) => void;
    },
  ): void {
    const write = this.writeOf(module, node);
    const callee = this.source.functionOf(module, node.callee);
    const method = memberName(node.callee);
    const passed = this.passedOn(module, node);

    if (write !== null) {
      found.writes.push(write);
    } else if (passed !== null) {
      const { writes, slots } = this.elementsOf({ module, node: passed });

      const marked = this.isMarked(module, node);

      for (const inner of writes) {
        found.writes.push({ ...inner, excused: inner.excused || marked });
      }
      found.slots.push(...slots);
    } else if (callee !== null) {
      const inside: Elements = { writes: [], slots: [], awaited: [] };

      for (const result of resultsOf(callee.node)) {
        this.gather({ module: callee.module, node: result }, inside, new Set(seen));
      }

      found.writes.push(...inside.writes);
      found.awaited.push(...inside.awaited);

      for (const taken of inside.slots) {
        if (taken.owner === callee.node) each([this.argumentAt(node, taken.key)]);
        else found.slots.push(taken);
      }
    } else if (method === "map" || method === "flatMap") {
      each(node.arguments);
    } else if (LIST_STEP.test(method ?? "") && node.callee.type === "MemberExpression") {
      each([node.callee.object, ...node.arguments.filter((argument) => !isFunction(argument))]);
    } else {
      each(node.arguments.filter((argument) => !isFunction(argument)));
    }
  }

  batchOf(
    module: Module,
    node: Node,
  ): { readonly statements: ReadonlyArray<Node>; readonly guarded: boolean } | null {
    if (node.type !== "CallExpression") return null;

    const [list] = node.arguments;

    if (memberName(node.callee) === "batch" && list !== undefined) {
      const { writes } = this.elementsOf({ module, node: list });

      return {
        statements: [list],
        guarded: writes.some(
          ({ table, operation }) => table?.name === GUARDS && operation === "insert",
        ),
      };
    }

    const callee = this.source.functionOf(module, node.callee);
    const slots = callee === null ? undefined : this.doors.get(callee.node);

    if (slots === undefined) return null;

    return {
      statements: Array.from(slots.keys(), (key) => this.argumentAt(node, key)).filter(
        (statement) => statement !== null,
      ),
      guarded: [...slots.values()].every(Boolean),
    };
  }

  asksOnly(name: string, module: Module, node: Node, statements: ReadonlyArray<Node>): boolean {
    const callee =
      node.type === "CallExpression" ? this.source.functionOf(module, node.callee) : null;
    const others =
      node.type === "CallExpression"
        ? node.arguments.filter((each) => !statements.includes(each) && !isDatabase(each))
        : [];
    const only = (placed: Placed): boolean => {
      const asked = [...this.tablesNamed(placed)].filter((table) => table !== GUARDS);

      return asked.length > 0 && asked.every((table) => table === name);
    };

    if (callee === null) return false;

    return others.length === 0
      ? only(callee)
      : others.every((other) => {
          const asks =
            other.type === "CallExpression" && other.arguments.every((each) => isDatabase(each))
              ? this.source.functionOf(module, other.callee)
              : null;

          return asks !== null && only(asks);
        });
  }

  private findDoors(): void {
    let opened = 1;

    while (opened > 0) {
      opened = 0;

      for (const { module, node } of this.source.nodesOf("CallExpression")) {
        if (this.opensDoor(module, node)) opened += 1;
      }
    }
  }

  private opensDoor(module: Module, node: Node): boolean {
    const batch = this.batchOf(module, node);
    let changed = false;

    for (const statement of batch?.statements ?? []) {
      for (const { owner, key } of this.elementsOf({ module, node: statement }).slots) {
        const slots = this.doors.get(owner) ?? new Map<string, boolean>();
        const guarded = (slots.get(key) ?? true) && batch?.guarded === true;

        changed ||= slots.get(key) !== guarded;
        this.doors.set(owner, slots.set(key, guarded));
      }
    }

    return changed;
  }

  asksFor(name: string, placed: Placed): boolean {
    return this.tablesNamed(placed, new Set(), true).has(name);
  }

  tablesNamed(
    { module, node }: Placed,
    seen = new Set<Node>(),
    always = false,
  ): ReadonlySet<string> {
    const names = new Set<string>();
    const open: Array<Node> = [node];

    for (let next = open.pop(); next !== undefined; next = open.pop()) {
      if (next.type === "MemberExpression" && !next.computed) {
        open.push(next.object);
      } else if (next.type === "Property" && !next.computed) {
        open.push(next.value);
      } else if (!always || next.type !== "CallExpression" || calleeName(next) !== "or") {
        open.push(...childrenOf(next));
      }

      const table = next.type === "Identifier" ? this.tableOf(module, next) : null;
      const held = next.type === "Identifier" ? this.source.named(module, next) : null;

      if (table !== null) names.add(table.name);
      else if (held?.kind === "value" && !seen.has(held.node)) {
        seen.add(held.node);

        for (const name of this.tablesNamed(held, seen, always)) names.add(name);
      }
    }

    return names;
  }
}
