import type { ESTree } from "vite";

import {
  childrenOf,
  isFunction,
  keyName,
  lineOf,
  memberName,
  namesBound,
  resultsOf,
  textOf,
  unwrapped,
} from "./source-model.ts";
import type { FunctionNode, Module, Node, Placed, SourceModel } from "./source-model.ts";

export interface Table {
  readonly name: string;
  readonly variable: string;
  readonly keys: ReadonlyArray<ReadonlyArray<string>>;
  readonly columns: ReadonlySet<string>;
}

interface Passage {
  readonly callable: FunctionNode;
  readonly call: Placed<ESTree.CallExpression>;
}

export type Through = ReadonlyArray<Passage>;

export interface Column {
  readonly name: string;
  readonly at: Placed;
  readonly value: Placed | null;
}

export interface Changed {
  readonly columns: ReadonlyArray<Column>;
  readonly whole: boolean;
  readonly sure: ReadonlySet<string>;
}

export interface Batch {
  readonly statements: ReadonlyArray<Node>;
  readonly guards: ReadonlyArray<Placed>;
}

interface Step extends Placed<ESTree.CallExpression> {
  readonly name: string;
}

export interface Write extends Placed<ESTree.CallExpression> {
  readonly operation: "insert" | "update" | "delete";
  readonly table: Table | null;
  readonly steps: ReadonlyArray<Step>;
  readonly excused: boolean;
  readonly through: Through;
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

const ADDS = /\+\s*(?:[1-9]|$)/u;

const MAX_DEPTH = 6;

export function isDatabase(node: Node): boolean {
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
    /^[\s(]*(?:1|true|1\s*=\s*1)[\s)]*$/u.test(node.quasi.quasis[0]?.value.raw ?? "")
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

export function isNothing(node: Node): boolean {
  return node.type === "Identifier" && node.name === "undefined";
}

function calleeName(node: ESTree.CallExpression): string | null {
  return node.callee.type === "Identifier" ? node.callee.name : memberName(node.callee);
}

function isGuard({ operation, table }: Write): boolean {
  return operation === "insert" && table?.name === GUARDS;
}

export function raises({ node: wrapped }: Placed): boolean {
  const node = unwrapped(wrapped);

  if (node.type === "BinaryExpression") {
    return (
      node.operator === "+" &&
      [node.left, node.right].some(
        (part) => part.type === "Literal" && typeof part.value === "number" && part.value > 0,
      )
    );
  }

  return (
    node.type === "TaggedTemplateExpression" &&
    node.quasi.quasis.some(({ value }) => ADDS.test(value.raw))
  );
}

export class SourceWrites {
  readonly source: SourceModel;
  private readonly tables = new Map<Node, Table | null>();
  private readonly running = new Map<Node, boolean>();
  private readonly doors = new Map<Node, Set<string>>();
  private readonly asked = new Map<Node, ReadonlySet<string>>();
  private readonly batches = new Map<Node, Batch | null>();
  private readonly conditions = new Map<Node, Set<string>>();
  private readonly made = new Map<Node, Write | null>();
  private readonly gathered = new Map<Node, Elements>();
  private readonly marker: Node | null;

  constructor(source: SourceModel) {
    this.source = source;

    for (const { module, node } of source.nodesOf("VariableDeclarator")) {
      if (
        node.type === "VariableDeclarator" &&
        node.id.type === "Identifier" &&
        node.init !== null
      ) {
        this.declaredTable(module, node.init, node.id.name);
      }
    }

    this.marker = this.findMarker();
    this.findConditions();
    this.findDoors();
  }

  operatorOf(module: Module, node: ESTree.CallExpression): string | null {
    return node.callee.type === "Identifier" || node.callee.type === "MemberExpression"
      ? (this.source.packageName(module, node.callee) ?? calleeName(node))
      : null;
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
      ...(Array.from(this.doors.keys()).some((door) => (this.conditions.get(door)?.size ?? 0) > 0)
        ? []
        : ["a function that puts writes behind a guard"]),
    ];
  }

  declared(): ReadonlyArray<Table> {
    return Array.from(this.tables.values()).filter((table) => table !== null);
  }

  knows(name: string): boolean {
    return this.declared().some((table) => table.name === name);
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

    const names =
      columns === undefined ? [] : this.columnsAt({ module: call.module, node: columns }).columns;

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
      columns: new Set(names.map((each) => each.name)),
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

  changedColumns(write: Write): Changed | null {
    const replaced = step(write, "onConflictDoUpdate");
    const set = step(write, "set");
    const module = (replaced ?? set)?.module;
    const value =
      replaced === null
        ? set?.value
        : this.source.propertyAt({ module: replaced.module, node: replaced.value }, "set")?.node;

    if (module === undefined || value === undefined) return null;

    return this.columnsAt({ module, node: value }, write.through);
  }

  given(through: Through, placed: Placed): Placed | "nothing" | null {
    const held = this.source.named(placed.module, unwrapped(placed.node));

    if (held?.kind !== "parameter") return null;

    const passage = through.findLast(({ callable }) => callable === held.node);
    const slot = this.slotOf(held.node, held.name, null);

    if (passage === undefined || slot === null) return null;

    return (
      this.argumentAt(passage.call, slot.key) ?? this.defaultOf(held, held.node, slot) ?? "nothing"
    );
  }

  private defaultOf({ module }: Placed, owner: FunctionNode, { key }: Slot): Placed | null {
    const [index, member] = key.split(".");
    const parameter = owner.params[Number(index)];

    if (member === undefined) {
      return parameter?.type === "AssignmentPattern" ? { module, node: parameter.right } : null;
    }

    const pattern = parameter?.type === "AssignmentPattern" ? parameter.left : parameter;

    for (const property of pattern?.type === "ObjectPattern" ? pattern.properties : []) {
      if (
        property.type === "Property" &&
        keyName(property.key) === member &&
        property.value.type === "AssignmentPattern"
      ) {
        return { module, node: property.value.right };
      }
    }

    return null;
  }

  private columnsAt(placed: Placed, through: Through = [], depth = 0): Changed {
    const sources = this.source.sourcesOf(this.passedInto(placed, through));
    const columns: Array<Column> = [];
    const assigned: Array<Set<string>> = [];
    let whole = true;

    for (const { module, node } of sources) {
      const given = new Set<string>();

      assigned.push(given);

      if (node.type !== "ObjectExpression" || depth > MAX_DEPTH) {
        whole = false;
        columns.push(...this.typedColumns({ module, node }));

        continue;
      }

      for (const property of node.properties) {
        if (property.type === "Property") {
          if (property.value.type !== "Literal" || property.value.value !== null) {
            given.add(keyName(property.key) ?? "");
          }

          columns.push({
            name: keyName(property.key) ?? "",
            at: { module, node: property },
            value: { module, node: property.value },
          });
        } else {
          const spread = this.columnsAt({ module, node: property.argument }, through, depth + 1);

          whole &&= spread.whole;
          columns.push(...spread.columns);
          for (const name of spread.sure) given.add(name);
        }
      }
    }

    const [first = new Set<string>(), ...rest] = assigned;
    const sure = new Set([...first].filter((name) => rest.every((given) => given.has(name))));

    return { columns, whole, sure };
  }

  isRaised({ value }: Column): boolean {
    return value !== null && this.source.sourcesOf(value).every((source) => raises(source));
  }

  passedInto(placed: Placed, through: Through): Placed {
    const given = this.given(through, placed);

    return given === null || given === "nothing" ? placed : given;
  }

  private typedColumns({ module, node }: Placed): ReadonlyArray<Column> {
    const held = this.source.named(module, node);

    if (held?.kind !== "parameter") return [];

    const typed = (each: Node): ReadonlyArray<Column> =>
      each.type === "TSPropertySignature"
        ? [{ name: keyName(each.key) ?? "", at: { module, node: each }, value: null }]
        : childrenOf(each).flatMap((child) => typed(child));

    return held.node.params
      .filter((parameter) => parameter.type === "Identifier" && parameter.name === held.name)
      .flatMap((parameter) => typed(parameter));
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

      return made === null || builder === null
        ? null
        : {
            ...made,
            steps: [...made.steps, ...steps],
            through: [...made.through, { callable: builder.node, call: { module, node: root } }],
          };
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
      : {
          module,
          node: first.node,
          operation: first.name,
          table,
          steps: rest,
          excused: false,
          through: [],
        };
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

  private argumentAt(
    { module, node: call }: Placed<ESTree.CallExpression>,
    key: string,
  ): Placed | null {
    const [index = "", member] = key.split(".");
    const argument = call.arguments[Number(index)];

    if (argument === undefined || isNothing(argument)) return null;

    return member === undefined
      ? { module, node: argument }
      : this.source.propertyAt({ module, node: argument }, member);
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
      const value = this.source.valueOf(module, node);

      if (held?.kind === "parameter") slot(this.slotOf(held.node, node.name, null));
      else if (held?.node.type === "VariableDeclarator") {
        if (held.node.init?.type === "AwaitExpression") found.awaited.push(node);
        else if (value !== null) this.gather(value, found, seen);
        else if (held.node.id.type === "ArrayPattern" && held.node.init !== null) {
          this.gather({ module: held.module, node: held.node.init }, found, seen);
        }

        for (const added of [
          ...this.source.pushedOnto(module, node),
          ...this.source.assignedTo(module, node),
        ]) {
          this.gather(added, found, seen);
        }
      }
    } else if (node.type === "MemberExpression") {
      const member = memberName(node);
      const held = this.source.named(module, node.object);

      const value = this.source.valueOf(module, node);

      if (held?.kind === "parameter" && member !== null) {
        slot(this.slotOf(held.node, held.name, member));
      } else if (value !== null) {
        this.gather(value, found, seen);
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

      const passage = { callable: callee.node, call: { module, node } };

      for (const inner of inside.writes) {
        found.writes.push({ ...inner, through: [...inner.through, passage] });
      }

      found.awaited.push(...inside.awaited);

      for (const taken of inside.slots) {
        const given =
          taken.owner === callee.node ? this.argumentAt({ module, node }, taken.key) : null;

        if (taken.owner !== callee.node) found.slots.push(taken);
        else if (given !== null) this.gather(given, found, seen);
      }
    } else if (method === "map" || method === "flatMap") {
      each(node.arguments);
    } else if (LIST_STEP.test(method ?? "") && node.callee.type === "MemberExpression") {
      each([node.callee.object, ...node.arguments.filter((argument) => !isFunction(argument))]);
    } else {
      each(node.arguments.filter((argument) => !isFunction(argument)));
    }
  }

  batchOf(module: Module, node: Node): Batch | null {
    if (node.type !== "CallExpression") return null;

    const known = this.batches.get(node);

    if (known !== undefined) return known;

    this.batches.set(node, null);

    const batch = this.batchAt(module, node);

    this.batches.set(node, batch);

    return batch;
  }

  private batchAt(module: Module, node: ESTree.CallExpression): Batch | null {
    const [list] = node.arguments;

    if (memberName(node.callee) === "batch" && list !== undefined) {
      return { statements: [list], guards: this.guardsIn({ module, node: list }) };
    }

    const callee = this.source.functionOf(module, node.callee);
    const slots = callee === null ? undefined : this.doors.get(callee.node);

    if (callee === null || slots === undefined) return null;

    const placed = { module, node };
    const conditions = this.conditions.get(callee.node) ?? new Set<string>();
    const statements = Array.from(slots, (key) => this.argumentAt(placed, key)?.node ?? null);
    const passed = this.conditionsPassed(callee, placed);

    return {
      statements: statements.filter((statement) => statement !== null),
      guards: [
        ...passed,
        ...this.guardsInside(callee).filter(
          (guard) => !this.namesCondition(callee.node, guard, conditions),
        ),
      ],
    };
  }

  private conditionsPassed(
    callee: Placed<FunctionNode>,
    call: Placed<ESTree.CallExpression>,
  ): ReadonlyArray<Placed> {
    const conditions = this.conditions.get(callee.node) ?? [];

    return Array.from(conditions, (key) => this.argumentAt(call, key)).filter(
      (condition) => condition !== null,
    );
  }

  private guardsInside(callable: Placed<FunctionNode>): ReadonlyArray<Placed> {
    const guards: Array<Placed> = [];

    const visit = (node: Node): void => {
      const batch = this.batchOf(callable.module, node);

      if (batch !== null) guards.push(...batch.guards);

      for (const child of childrenOf(node)) visit(child);
    };

    if (callable.node.body !== null) visit(callable.node.body);

    return guards;
  }

  private namesCondition(
    owner: FunctionNode,
    { module, node }: Placed,
    conditions: ReadonlySet<string>,
  ): boolean {
    const held = this.source.named(module, node);

    if (held?.kind === "parameter" && held.node === owner && !isDatabase(node)) {
      const slot = this.slotOf(owner, held.name, null);

      return slot !== null && conditions.has(slot.key);
    }

    return childrenOf(node).some((child) =>
      this.namesCondition(owner, { module, node: child }, conditions),
    );
  }

  private guardsIn({ module, node: wrapped }: Placed, depth = 0): ReadonlyArray<Placed> {
    const node = unwrapped(wrapped);

    if (depth > MAX_DEPTH) return [];

    if (node.type === "ArrayExpression") {
      return node.elements.flatMap((element) => {
        if (element === null) return [];

        if (element.type === "SpreadElement") {
          return this.guardsIn({ module, node: element.argument }, depth + 1);
        }

        return this.elementsOf({ module, node: element }).writes.some((write) => isGuard(write))
          ? [{ module, node: element }]
          : [];
      });
    }

    const held = this.source.valueOf(module, node);

    if (held !== null) {
      return [
        ...this.guardsIn(held, depth + 1),
        ...this.source
          .pushedOnto(module, node)
          .filter((each) => this.elementsOf(each).writes.some((write) => isGuard(write))),
      ];
    }

    const callee =
      node.type === "CallExpression" ? this.source.functionOf(module, node.callee) : null;

    if (callee === null || node.type !== "CallExpression") return [];

    const inside = resultsOf(callee.node).flatMap((result) =>
      this.guardsIn({ module: callee.module, node: result }, depth + 1),
    );
    const conditions = this.conditions.get(callee.node) ?? new Set<string>();

    return inside.length === 0
      ? []
      : [
          ...this.conditionsPassed(callee, { module, node }),
          ...inside.filter((guard) => !this.namesCondition(callee.node, guard, conditions)),
        ];
  }

  conditionsGiven(module: Module, node: Node): ReadonlyArray<Placed> {
    if (node.type !== "CallExpression") return [];

    const write = memberName(node.callee) === "select" ? this.writeOf(module, node) : null;

    if (write !== null) {
      return write.table?.name === GUARDS
        ? node.arguments.flatMap((query) => this.asksOf({ module, node: query }))
        : [];
    }

    const callee = this.source.functionOf(module, node.callee);

    return callee === null ? [] : this.conditionsPassed(callee, { module, node });
  }

  private asksOf({ module, node: query }: Placed): ReadonlyArray<Placed> {
    const wheres = this.wheresIn({ module, node: query });

    if (wheres.length > 0 || query.type !== "CallExpression") return wheres;

    return query.arguments.filter((each) => !isDatabase(each)).map((node) => ({ module, node }));
  }

  private wheresIn({ module, node }: Placed): ReadonlyArray<Placed> {
    if (node.type === "CallExpression" && memberName(node.callee) === "where") {
      return node.arguments.map((each) => ({ module, node: each }));
    }

    return childrenOf(node).flatMap((child) => this.wheresIn({ module, node: child }));
  }

  private findConditions(): void {
    const calls = this.source.nodesOf("CallExpression");
    let marked = -1;
    let total = 0;

    while (total > marked) {
      marked = total;

      for (const { module, node } of calls) {
        for (const condition of this.conditionsGiven(module, node)) {
          total += this.markConditions(condition);
        }
      }
    }
  }

  private markConditions({ module, node }: Placed): number {
    const held = this.source.named(module, node);
    const slot =
      held?.kind === "parameter" && !isDatabase(node)
        ? this.slotOf(held.node, held.name, null)
        : null;
    let added = 0;

    if (slot !== null) {
      const conditions = this.conditions.get(slot.owner) ?? new Set<string>();

      if (!conditions.has(slot.key)) added += 1;

      this.conditions.set(slot.owner, conditions.add(slot.key));
    }

    for (const child of childrenOf(node)) added += this.markConditions({ module, node: child });

    return added;
  }

  isHeldBy(name: string, { module, node: wrapped }: Placed): boolean {
    const node = unwrapped(wrapped);
    const held = this.source.valueOf(module, node);

    if (held !== null) return this.isHeldBy(name, held);

    if (node.type === "TaggedTemplateExpression") {
      return (
        node.quasi.expressions.length > 0 &&
        node.quasi.quasis.every(({ value }) => /^(?:\s|and|\(|\))*$/iu.test(value.raw)) &&
        node.quasi.expressions.every((part) => this.isHeldBy(name, { module, node: part }))
      );
    }

    if (node.type !== "CallExpression") return false;

    if (this.operatorOf(module, node) === "and") {
      return node.arguments.every((part) => this.isHeldBy(name, { module, node: part }));
    }

    const callee = this.source.functionOf(module, node.callee);

    if (callee === null) return false;

    const conditions = this.conditionsGiven(module, node);

    if (conditions.length > 0) return conditions.every((part) => this.isHeldBy(name, part));

    const asked = [...this.tablesNamed(callee)].filter(
      (table) => table !== GUARDS && !table.includes("."),
    );

    return (
      node.arguments.every((each) => isDatabase(each) || each.type === "Literal") &&
      asked.length > 0 &&
      asked.every((table) => table === name)
    );
  }

  private findDoors(): void {
    let opened = 1;

    while (opened > 0) {
      opened = 0;

      for (const { module, node } of this.source.nodesOf("CallExpression")) {
        if (this.opensDoor(module, node)) opened += 1;
      }
    }

    this.batches.clear();
  }

  private opensDoor(module: Module, node: Node): boolean {
    if (node.type !== "CallExpression") return false;

    const callee = this.source.functionOf(module, node.callee);
    const [list] = node.arguments;
    const statements =
      memberName(node.callee) === "batch" && list !== undefined
        ? [{ module, node: list }]
        : Array.from(callee === null ? [] : (this.doors.get(callee.node) ?? []), (key) =>
            this.argumentAt({ module, node }, key),
          );
    let changed = false;

    for (const statement of statements) {
      for (const { owner, key } of statement === null ? [] : this.elementsOf(statement).slots) {
        const slots = this.doors.get(owner) ?? new Set<string>();

        changed ||= !slots.has(key);
        this.doors.set(owner, slots.add(key));
      }
    }

    return changed;
  }

  private asksFor(name: string, placed: Placed, through: Through = []): boolean {
    const known = through.length === 0 ? this.asked.get(placed.node) : undefined;
    const names = known ?? this.tablesNamed(placed, new Set(), { always: true, through });

    if (through.length === 0) this.asked.set(placed.node, names);

    return names.has(name);
  }

  mayAsk(names: ReadonlyArray<string>, condition: Placed): boolean {
    const held = this.source.named(condition.module, condition.node);

    return (
      this.asksAny(names, condition) ||
      (held?.kind === "parameter" &&
        this.source
          .givenTo(held.node, held.name)
          .some((each) => each !== null && this.asksAny(names, each)))
    );
  }

  asksAny(
    names: ReadonlyArray<string>,
    condition: Placed,
    through: Through = [],
    seen: ReadonlySet<Node> = new Set(),
  ): boolean {
    if (seen.has(condition.node)) return true;

    const held = this.source.named(condition.module, condition.node);
    const given =
      held?.kind === "parameter" && this.given(through, condition) === null
        ? this.source.givenTo(held.node, held.name)
        : [];

    return (
      names.some((name) => this.asksFor(name, condition, through)) ||
      (given.length > 0 &&
        given.every(
          (each) =>
            each !== null && this.asksAny(names, each, [], new Set([...seen, condition.node])),
        ))
    );
  }

  tablesNamed(
    { module, node }: Placed,
    seen = new Set<Node>(),
    { always = false, through = [] }: Readonly<{ always?: boolean; through?: Through }> = {},
  ): ReadonlySet<string> {
    const names = new Set<string>();
    const open: Array<Node> = [node];

    for (let next = open.pop(); next !== undefined; next = open.pop()) {
      if (next.type === "MemberExpression" && !next.computed) {
        const column = this.columnOf(module, next);

        if (column !== null) names.add(`${column.table.name}.${column.column}`);

        open.push(next.object);
      } else if (next.type === "Property" && !next.computed) {
        open.push(next.value);
      } else if (
        !always ||
        next.type !== "CallExpression" ||
        this.operatorOf(module, next) !== "or"
      ) {
        open.push(...childrenOf(next));
      }

      const table = next.type === "Identifier" ? this.tableOf(module, next) : null;
      const held = next.type === "Identifier" ? this.source.named(module, next) : null;

      const given = held?.kind === "parameter" ? this.given(through, { module, node: next }) : held;

      if (table !== null) names.add(table.name);
      else if (given !== null && given !== "nothing" && !seen.has(given.node)) {
        seen.add(given.node);

        for (const name of this.tablesNamed(given, seen, { always, through })) names.add(name);
      }
    }

    return names;
  }
}
