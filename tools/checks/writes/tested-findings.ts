import {
  childrenOf,
  isFunction,
  keyName,
  memberName,
  namesBound,
  resultsOf,
  unwrapped,
} from "./source-model.ts";
import type { FunctionNode, Module, Node, Placed } from "./source-model.ts";
import { finding, has, step } from "./source-writes.ts";
import type { SourceWrites, Table, Through, Write } from "./source-writes.ts";
import type { WriteFindings } from "./write-findings.ts";

const VERSIONS = ["generation", "revision"];

const GUARD_KEY = /^(?:holds|guard)$/u;

const PICKS_ONE = /^(?:at|find|findLast|shift|pop)$/u;

const TESTS_EACH = /^(?:every|filter|find|findIndex|findLast|some)$/u;

const MAX_HOPS = 8;

interface Read {
  readonly table: Table;
  readonly selected: ReadonlyMap<string, string> | null;
  readonly filtered: ReadonlyArray<string>;
}

type Bound =
  | { readonly kind: "row"; readonly read: Read }
  | { readonly kind: "values"; readonly columns: ReadonlyArray<string> }
  | { readonly kind: "table"; readonly table: Table };

type Environment = ReadonlyMap<Node, ReadonlyMap<string, Bound>>;

interface Reached {
  readonly site: Placed;
  readonly write: Write;
  readonly from: number;
  readonly guards: ReadonlyArray<Placed>;
  readonly through: Through;
  readonly seen: ReadonlySet<Node>;
}

interface Span {
  readonly at: number;
  readonly until: number;
}

type Tested = ReadonlyMap<string, ReadonlyArray<Span>>;

interface Move {
  readonly columns: ReadonlySet<string>;
  readonly sure: ReadonlySet<string>;
}

type Moves = ReadonlyMap<string, ReadonlyArray<Move>>;

function awaited(wrapped: Node): Node {
  const node = unwrapped(wrapped);

  if (node.type === "AwaitExpression") return awaited(node.argument);

  return node.type === "ChainExpression" ? awaited(node.expression) : node;
}

function distinct(columns: ReadonlyArray<string>): ReadonlyArray<string> {
  return [...new Set(columns)];
}

function exits(node: Node): boolean {
  const last = node.type === "BlockStatement" ? node.body.at(-1) : node;

  return ["ReturnStatement", "ThrowStatement", "ContinueStatement"].includes(last?.type ?? "");
}

function chainedResults(node: Node): ReadonlyArray<Node> {
  if (node.type !== "CallExpression" || memberName(node.callee) !== "then") return [];

  const [next] = node.arguments;

  return next !== undefined && isFunction(next) ? resultsOf(next) : [];
}

function parametersBound(callable: FunctionNode): ReadonlyArray<Node> {
  return callable.params.map((parameter) =>
    parameter.type === "AssignmentPattern" ? parameter.left : parameter,
  );
}

export class TestedFindings {
  private readonly writes: SourceWrites;
  private readonly conditions: WriteFindings;
  private readonly bindings = new Map<string, Bound | null>();
  private readonly tests = new Map<Node, ReadonlyArray<string>>();
  private readonly executions = new Map<Node, Array<Placed & { guards: ReadonlyArray<Placed> }>>();

  constructor(writes: SourceWrites, conditions: WriteFindings) {
    this.writes = writes;
    this.conditions = conditions;
  }

  all(): ReadonlyArray<string> {
    const { source } = this.writes;
    const moves = this.moves();
    const found = new Map<Node, string>();

    for (const { module, node, write, guards } of this.conditions.run()) {
      const known = this.executions.get(write.node) ?? [];

      this.executions.set(write.node, [...known, { module, node, guards }]);
    }

    for (const { module, node } of [
      ...source.nodesOf("FunctionDeclaration"),
      ...source.nodesOf("FunctionExpression"),
      ...source.nodesOf("ArrowFunctionExpression"),
    ]) {
      if (!isFunction(node) || node.body === null) continue;

      const tested = this.testedIn(module, node.body);

      if (tested.size === 0) continue;

      for (const reached of this.reachedFrom(module, node.body)) {
        const unnamed = this.unnamed(reached, tested, moves);
        const { site, write } = reached;

        const place = write.module === site.module ? write : site;

        if (unnamed.length > 0 && !found.has(place.node)) {
          found.set(
            place.node,
            finding(
              place,
              `this ${write.operation} of ${write.table?.variable ?? ""} follows a test of ${unnamed.join(", ")} that its condition does not name, so a row that changed since the read is still written; compare what was tested in the statement or in a guard, or wrap the write in evenIfOvertaken() when it is right in every case`,
            ),
          );
        }
      }
    }

    return [...found.values()].toSorted();
  }

  private moves(): Moves {
    const updates = new Map<string, Array<Move>>();

    for (const { module, node } of this.writes.source.nodesOf("CallExpression")) {
      const write = this.writes.writeOf(module, node);
      const table = write?.table ?? null;

      if (write === null || table === null) continue;

      if (step(write, "set") === null && step(write, "onConflictDoUpdate") === null) continue;

      const changed = this.writes.changedColumns(write);
      const of = (name: string): string => `${table.name}.${name}`;
      const known = updates.get(table.name) ?? [];

      updates.set(table.name, [
        ...known,
        {
          columns: new Set(changed?.columns.map(({ name }) => of(name)) ?? []),
          sure: new Set(Array.from(changed?.sure ?? [], of)),
        },
      ]);
    }

    return updates;
  }

  private unnamed(
    { write, from, guards, through, seen }: Reached,
    tested: Tested,
    updates: Moves,
  ): ReadonlyArray<string> {
    const { table } = write;

    if (
      table === null ||
      write.excused ||
      (write.operation === "insert" && !has(write, "onConflictDoUpdate"))
    ) {
      return [];
    }

    const changes = updates.get(table.name) ?? [];
    const columns = Array.from(tested)
      .filter(
        ([column, spans]) =>
          column.startsWith(`${table.name}.`) &&
          changes.some((move) => move.columns.has(column)) &&
          spans.some(({ at, until }) => at < from && from < until),
      )
      .map(([column]) => column);

    if (columns.length === 0) return [];

    const passed = [...through, ...write.through];
    const asked = (conditions: ReadonlyArray<Placed>): ((column: string) => boolean) => {
      const names = new Set(
        conditions.flatMap((condition) => [
          ...this.writes.tablesNamed(condition, new Set(), { through: passed }),
        ]),
      );

      return (column) =>
        names.has(column) ||
        conditions.some((condition) => this.writes.asksAny([column], condition, passed));
    };
    const here = asked([...this.conditionsOf(write), ...guards]);
    const batches = (this.executions.get(write.node) ?? [])
      .filter(({ node }) => seen.has(node))
      .map((batch) => asked(batch.guards));
    const isNamed = (column: string): boolean =>
      here(column) || (batches.length > 0 && batches.every((batch) => batch(column)));

    if (VERSIONS.some((version) => isNamed(`${table.name}.${version}`))) return [];

    const movesWith = (column: string): boolean => {
      const moving = changes.filter((move) => move.columns.has(column));

      return (
        moving.length > 0 &&
        Array.from(table.columns, (other) => `${table.name}.${other}`).some(
          (other) => moving.every((move) => move.sure.has(other)) && isNamed(other),
        )
      );
    };

    return columns.filter((column) => !isNamed(column) && !movesWith(column)).toSorted();
  }

  private conditionsOf(write: Write): ReadonlyArray<Placed> {
    return write.steps.flatMap(({ module, node, name }) => {
      if (name === "where") return node.arguments.map((each) => ({ module, node: each }));

      if (name !== "onConflictDoUpdate") return [];

      const [given] = node.arguments;

      return given === undefined
        ? []
        : ["setWhere", "targetWhere", "where"].flatMap(
            (key) => this.writes.source.propertyAt({ module, node: given }, key) ?? [],
          );
    });
  }

  private reachedFrom(module: Module, body: Node): ReadonlyArray<Reached> {
    const reached: Array<Reached> = [];
    const entered = new Set<Node>();
    const seen = new Set<Node>();

    const visit = (
      at: Module,
      node: Node,
      route: Readonly<Pick<Reached, "guards" | "through">> & {
        readonly from: number | null;
      },
    ): void => {
      const write =
        node.type === "CallExpression" || node.type === "Identifier"
          ? this.writes.writeOf(at, this.outermost(node))
          : null;
      const from = route.from ?? node.start;

      if (node.type === "CallExpression") seen.add(node);

      if (write !== null) {
        const site = { module: at, node };

        reached.push({
          site,
          write,
          from,
          guards: [...route.guards, ...this.guardsBeside(site)],
          through: route.through,
          seen,
        });

        return;
      }

      if (node.type === "CallExpression") {
        const callee = this.writes.source.functionOf(at, node.callee);

        if (
          callee !== null &&
          !entered.has(callee.node) &&
          callee.node.body !== null &&
          (callee.module === module || !this.writes.runs(callee))
        ) {
          entered.add(callee.node);
          visit(callee.module, callee.node.body, {
            from,
            guards: [...route.guards, ...this.guardsBeside({ module: at, node })],
            through: [...route.through, { callable: callee.node, call: { module: at, node } }],
          });
          entered.delete(callee.node);
        }
      }

      for (const child of childrenOf(node)) visit(at, child, route);
    };

    visit(module, body, { from: null, guards: [], through: [] });

    return reached;
  }

  private outermost(node: Node): Node {
    const { source } = this.writes;
    const member = source.parentOf(node);
    const call = member === null ? null : source.parentOf(member);

    return member?.type === "MemberExpression" &&
      member.object === node &&
      call?.type === "CallExpression" &&
      call.callee === member
      ? this.outermost(call)
      : node;
  }

  private guardsBeside({ module, node }: Placed): ReadonlyArray<Placed> {
    const guards: Array<Placed> = [];
    let child = node;

    for (
      let around = this.writes.source.parentOf(node);
      around !== null && !isFunction(around);
      child = around, around = this.writes.source.parentOf(around)
    ) {
      if (around.type === "ArrayExpression") {
        for (const element of around.elements) {
          if (element !== null && element !== child) {
            const held = this.writes.source.valueOf(module, element);

            guards.push(...this.conditionsWithin(held ?? { module, node: element }));
          }
        }
      }

      if (around.type === "ObjectExpression") {
        for (const property of around.properties) {
          if (property.type === "Property" && GUARD_KEY.test(keyName(property.key) ?? "")) {
            guards.push({ module, node: property.value });
          }
        }
      }

      if (around.type === "CallExpression") {
        guards.push(
          ...(this.writes.batchOf(module, around)?.guards ?? []),
          ...this.writes.conditionsGiven(module, around),
        );
      }
    }

    return guards;
  }

  private conditionsWithin({ module, node }: Placed): ReadonlyArray<Placed> {
    if (isFunction(node)) return [];

    return [
      ...this.writes.conditionsGiven(module, node),
      ...childrenOf(node).flatMap((child) => this.conditionsWithin({ module, node: child })),
    ];
  }

  private testedIn(module: Module, body: Node): Tested {
    const tested = new Map<string, Array<Span>>();

    const visit = (node: Node, until: number): void => {
      const columns = this.tests.get(node) ?? this.columnsTestedBy(module, node);

      this.tests.set(node, columns);

      for (const column of columns) {
        const spans = tested.get(column) ?? [];

        spans.push({ at: node.start, until });
        tested.set(column, spans);
      }

      for (const child of childrenOf(node)) {
        const isLeft = node.type === "IfStatement" && child !== node.test && exits(child);

        visit(child, isLeft ? Math.min(until, child.end) : until);
      }
    };

    visit(body, Number.POSITIVE_INFINITY);

    return tested;
  }

  private columnsTestedBy(module: Module, node: Node): ReadonlyArray<string> {
    const read = (part: Node): ReadonlyArray<string> =>
      this.columnsRead(module, part, new Map(), 0);

    if (
      node.type === "IfStatement" ||
      node.type === "ConditionalExpression" ||
      node.type === "WhileStatement"
    ) {
      return read(node.test);
    }

    if (node.type === "SwitchStatement") return read(node.discriminant);

    if (node.type === "LogicalExpression") {
      return node.right.type === "Literal" ? [] : read(node.left);
    }

    if (node.type === "ExpressionStatement") {
      const expression = awaited(node.expression);

      return expression.type === "CallExpression"
        ? this.columnsAsserted(module, expression, new Map(), 0)
        : [];
    }

    return node.type === "CallExpression" && TESTS_EACH.test(memberName(node.callee) ?? "")
      ? this.columnsOfCallback(module, node, new Map(), 0)
      : [];
  }

  private columnsAsserted(
    module: Module,
    call: Node,
    environment: Environment,
    hops: number,
  ): ReadonlyArray<string> {
    if (call.type !== "CallExpression" || hops > MAX_HOPS) return [];

    const callee = this.writes.source.functionOf(module, call.callee);

    if (callee === null || callee.node.body === null) return [];

    const inside = this.passed(module, call, callee.node, environment, hops);
    const columns: Array<string> = [];

    const throws = (node: Node): boolean =>
      node.type === "ThrowStatement" || childrenOf(node).some((child) => throws(child));

    const visit = (node: Node): void => {
      if (node.type === "IfStatement" && throws(node.consequent)) {
        columns.push(...this.columnsRead(callee.module, node.test, inside, hops + 1));
      }

      for (const child of childrenOf(node)) visit(child);
    };

    visit(callee.node.body);

    return columns;
  }

  private columnsOfCallback(
    module: Module,
    call: Node,
    environment: Environment,
    hops: number,
  ): ReadonlyArray<string> {
    if (call.type !== "CallExpression" || call.callee.type !== "MemberExpression") return [];

    const [each] = call.arguments;
    const rows = this.rowsOf(module, call.callee.object, environment, hops + 1);

    if (each === undefined || rows === null) return [];

    const callback = isFunction(each)
      ? { module, node: each }
      : this.writes.source.functionOf(module, each);

    if (callback === null || callback.node.body === null) return [];

    const [first] = parametersBound(callback.node);
    const bound = new Map<string, Bound>();

    if (first !== undefined) this.bindPattern(first, { kind: "row", read: rows }, bound);

    return this.columnsRead(
      callback.module,
      callback.node.body,
      new Map([...environment, [callback.node, bound]]),
      hops + 1,
    );
  }

  private passed(
    module: Module,
    call: Node,
    callable: FunctionNode,
    environment: Environment,
    hops: number,
  ): Environment {
    const bound = new Map<string, Bound>();

    if (call.type === "CallExpression") {
      for (const [index, pattern] of parametersBound(callable).entries()) {
        const argument = call.arguments[index];
        const held =
          argument === undefined ? null : this.heldBy(module, argument, environment, hops + 1);

        if (held !== null) this.bindPattern(pattern, held, bound);
      }
    }

    return new Map([...environment, [callable, bound]]);
  }

  private bindPattern(pattern: Node, held: Bound, into: Map<string, Bound>): void {
    if (pattern.type === "Identifier") {
      const known = into.get(pattern.name);

      into.set(
        pattern.name,
        known?.kind === "values" && held.kind === "values"
          ? { kind: "values", columns: [...known.columns, ...held.columns] }
          : held,
      );
    }

    if (pattern.type === "ArrayPattern" && held.kind === "row") {
      for (const element of pattern.elements) {
        if (element !== null) this.bindPattern(element, held, into);
      }
    }

    if (pattern.type !== "ObjectPattern" || held.kind !== "row") return;

    for (const property of pattern.properties) {
      if (property.type !== "Property") continue;

      const columns = this.columnsOf(held.read, keyName(property.key) ?? "");

      for (const name of namesBound(property.value)) into.set(name, { kind: "values", columns });
    }
  }

  private heldBy(module: Module, node: Node, environment: Environment, hops: number): Bound | null {
    const table = this.tableAt(module, node, environment, hops);

    if (table !== null) return { kind: "table", table };

    const read = this.rowsOf(module, node, environment, hops);

    if (read !== null) return { kind: "row", read };

    const columns = this.columnsRead(module, node, environment, hops);

    return columns.length === 0 ? null : { kind: "values", columns };
  }

  private tableAt(
    module: Module,
    node: Node,
    environment: Environment,
    hops: number,
  ): Table | null {
    const table = this.writes.tableOf(module, node);

    if (table !== null || node.type !== "Identifier") return table;

    const held = this.writes.source.named(module, node);
    const bound =
      held?.kind === "parameter" && environment.has(held.node)
        ? this.bound(module, node, environment, hops + 1)
        : null;

    return bound?.kind === "table" ? bound.table : null;
  }

  private columnsOf({ table, selected }: Read, property: string): ReadonlyArray<string> {
    const chosen = selected?.get(property);

    if (chosen !== undefined) return [chosen];

    return table.columns.has(property) ? [`${table.name}.${property}`] : [];
  }

  private columnsRead(
    module: Module,
    wrapped: Node,
    environment: Environment,
    hops: number,
  ): ReadonlyArray<string> {
    const node = awaited(wrapped);
    const next = (part: Node): ReadonlyArray<string> =>
      this.columnsRead(module, part, environment, hops);

    if (hops > MAX_HOPS) return [];

    if (node.type === "MemberExpression") {
      const rows = this.rowsOf(module, node.object, environment, hops + 1);
      const property = memberName(node);

      if (rows !== null && property === "length") return rows.filtered;

      if (rows !== null && property !== null) {
        const columns = this.columnsOf(rows, property);

        return node.optional && this.beyondKeys(rows.table, columns).length === 0
          ? [...columns, ...rows.filtered]
          : columns;
      }

      return node.computed ? [...next(node.object), ...next(node.property)] : next(node.object);
    }

    if (node.type === "Identifier") {
      const held = this.bound(module, node, environment, hops + 1);

      if (held === null) return [];

      if (held.kind === "table") return [];

      return held.kind === "row" ? held.read.filtered : held.columns;
    }

    if (node.type === "Property") return next(node.value);

    if (node.type === "CallExpression") {
      return distinct([
        ...this.columnsAnswered(module, node, environment, hops),
        ...chainedResults(node).flatMap((result) => next(result)),
        ...(TESTS_EACH.test(memberName(node.callee) ?? "")
          ? this.columnsOfCallback(module, node, environment, hops)
          : []),
        ...childrenOf(node).flatMap((child) => (isFunction(child) ? [] : next(child))),
      ]);
    }

    return isFunction(node) ? [] : distinct(childrenOf(node).flatMap((child) => next(child)));
  }

  private columnsAnswered(
    module: Module,
    call: Node,
    environment: Environment,
    hops: number,
  ): ReadonlyArray<string> {
    const callee =
      call.type === "CallExpression" ? this.writes.source.functionOf(module, call.callee) : null;

    if (callee === null || callee.node.body === null) return [];

    const inside = this.passed(module, call, callee.node, environment, hops);
    const answers: Array<Node> = [...resultsOf(callee.node)];

    const visit = (node: Node): void => {
      if (isFunction(node)) return;

      if (node.type === "IfStatement") answers.push(node.test);

      for (const child of childrenOf(node)) visit(child);
    };

    visit(callee.node.body);

    return answers.flatMap((answer) =>
      this.rowsOf(callee.module, answer, inside, hops + 1) === null
        ? this.columnsRead(callee.module, answer, inside, hops + 1)
        : [],
    );
  }

  private rowsOf(
    module: Module,
    wrapped: Node,
    environment: Environment,
    hops: number,
  ): Read | null {
    const node = awaited(wrapped);

    if (hops > MAX_HOPS) return null;

    if (node.type === "Identifier") {
      const held = this.bound(module, node, environment, hops + 1);

      return held?.kind === "row" ? held.read : null;
    }

    if (node.type === "MemberExpression") {
      if (node.computed) return this.rowsOf(module, node.object, environment, hops + 1);

      const value = this.writes.source.valueOf(module, node.object);
      const member =
        value === null
          ? null
          : this.memberAnswered(value, memberName(node) ?? "", environment, hops + 1);

      return member?.kind === "row" ? member.read : null;
    }

    if (node.type === "ConditionalExpression" || node.type === "LogicalExpression") {
      const parts =
        node.type === "ConditionalExpression"
          ? [node.consequent, node.alternate]
          : [node.left, node.right];

      return (
        parts
          .map((part) => this.rowsOf(module, part, environment, hops + 1))
          .find((read) => read !== null) ?? null
      );
    }

    if (node.type !== "CallExpression") return null;

    const chained = chainedResults(node);
    const taken = chained
      .map((result) => this.rowsOf(module, result, environment, hops + 1))
      .find((read) => read !== null);

    if (taken !== undefined) return taken;

    return chained.some(
      (result) => this.columnsRead(module, result, environment, hops + 1).length > 0,
    )
      ? null
      : (this.queried(module, node, environment, hops) ??
          this.answeredRows(module, node, environment, hops));
  }

  private answeredRows(
    module: Module,
    call: Node,
    environment: Environment,
    hops: number,
  ): Read | null {
    if (call.type !== "CallExpression") return null;

    if (call.callee.type === "MemberExpression" && PICKS_ONE.test(memberName(call.callee) ?? "")) {
      return this.rowsOf(module, call.callee.object, environment, hops + 1);
    }

    const callee = this.writes.source.functionOf(module, call.callee);

    if (callee === null) return null;

    const inside = this.passed(module, call, callee.node, environment, hops);

    for (const result of resultsOf(callee.node)) {
      const read = this.rowsOf(callee.module, result, inside, hops + 1);

      if (read !== null) return read;
    }

    return null;
  }

  private queried(module: Module, call: Node, environment: Environment, hops: number): Read | null {
    let table: Table | null = null;
    let selection: Node | null = null;
    const conditions: Array<Node> = [];
    let link = awaited(call);

    while (link.type === "CallExpression" && link.callee.type === "MemberExpression") {
      const name = memberName(link.callee);
      const [first] = link.arguments;

      if (name === "from" && first !== undefined) {
        table = this.tableAt(module, first, environment, hops);
      }

      if (name === "where" && first !== undefined) conditions.push(first);

      if (name === "select" || name === "selectDistinct") selection = first ?? null;

      link = awaited(link.callee.object);
    }

    const filtered = conditions.flatMap((condition) =>
      Array.from(this.writes.tablesNamed({ module, node: condition })).filter((name) =>
        name.includes("."),
      ),
    );

    if (table !== null) {
      return {
        table,
        selected: selection === null ? null : this.selected({ module, node: selection }),
        filtered: this.beyondKeys(table, filtered),
      };
    }

    if (link === call) return null;

    const inner =
      link.type === "CallExpression" ? this.rowsOf(module, link, environment, hops + 1) : null;

    return inner === null
      ? null
      : {
          ...inner,
          filtered: [...inner.filtered, ...this.beyondKeys(inner.table, filtered)],
        };
  }

  private beyondKeys(table: Table, columns: ReadonlyArray<string>): ReadonlyArray<string> {
    return columns.filter((column) => {
      const [name, property = ""] = column.split(".");

      return (
        name === table.name &&
        property !== "id" &&
        !table.keys.some((key) => key.includes(property))
      );
    });
  }

  private selected(placed: Placed): ReadonlyMap<string, string> {
    const selected = new Map<string, string>();

    for (const { module, node } of this.writes.source.sourcesOf(placed)) {
      if (node.type !== "ObjectExpression") continue;

      for (const property of node.properties) {
        if (property.type !== "Property") continue;

        const column = this.writes.columnOf(module, property.value);

        if (column !== null) {
          selected.set(keyName(property.key) ?? "", `${column.table.name}.${column.column}`);
        }
      }
    }

    return selected;
  }

  private bound(module: Module, node: Node, environment: Environment, hops: number): Bound | null {
    const held = this.writes.source.named(module, node);

    if (held === null || hops > MAX_HOPS) return null;

    if (held.kind === "parameter") {
      const given = environment.get(held.node);

      if (given !== undefined) return given.get(held.name) ?? null;
    }

    if (held.kind === "value" && this.dependsOn(held.node, environment)) {
      return this.boundByDeclaration(held.module, held.node, held.name, environment, hops);
    }

    const key = `${held.module.path}:${String(held.node.start)}:${held.name}`;
    const known = this.bindings.get(key);

    if (known !== undefined) return known;

    this.bindings.set(key, null);

    const found =
      held.kind === "parameter"
        ? this.boundByCallers(held, held.name)
        : this.boundByDeclaration(held.module, held.node, held.name, new Map(), 0);

    this.bindings.set(key, found);

    return found;
  }

  private dependsOn(node: Node, environment: Environment): boolean {
    const around = this.writes.source.functionAround(node);

    return around !== null && (environment.has(around) || this.dependsOn(around, environment));
  }

  private boundByCallers({ module, node }: Placed<FunctionNode>, name: string): Bound | null {
    const index = node.params.findIndex((parameter) => namesBound(parameter).includes(name));
    const pattern = parametersBound(node)[index];

    if (pattern === undefined) return null;

    const taken = this.writes.source.parentOf(node);
    const receiver =
      taken?.type === "CallExpression" &&
      taken.callee.type === "MemberExpression" &&
      index === 0 &&
      memberName(taken.callee) !== "reduce"
        ? taken.callee.object
        : null;
    const rows = receiver === null ? null : this.rowsOf(module, receiver, new Map(), 0);
    const bound = new Map<string, Bound>();

    if (rows !== null) this.bindPattern(pattern, { kind: "row", read: rows }, bound);

    for (const { module: at, node: call } of this.writes.source.callsOf(node)) {
      const argument = call.arguments[index];
      const held = argument === undefined ? null : this.heldBy(at, argument, new Map(), 0);

      if (held !== null) this.bindPattern(pattern, held, bound);
    }

    return bound.get(name) ?? null;
  }

  private boundByDeclaration(
    module: Module,
    declaration: Node,
    name: string,
    environment: Environment,
    hops: number,
  ): Bound | null {
    if (declaration.type !== "VariableDeclarator") return null;

    const list = this.writes.source.parentOf(declaration);
    const loop = list === null ? null : this.writes.source.parentOf(list);
    const value =
      declaration.init ??
      (loop?.type === "ForOfStatement" && loop.left === list ? loop.right : null);

    if (value === null) return null;

    return this.taken(module, declaration.id, value, name, environment, hops);
  }

  private taken(
    module: Module,
    pattern: Node,
    value: Node,
    name: string,
    environment: Environment,
    hops: number,
  ): Bound | null {
    if (pattern.type === "Identifier") {
      const held = this.heldBy(module, value, environment, hops + 1);

      return pattern.name === name ? held : null;
    }

    if (pattern.type === "AssignmentPattern") {
      return this.taken(module, pattern.left, value, name, environment, hops);
    }

    if (pattern.type === "ArrayPattern") {
      const index = pattern.elements.findIndex((element) => namesBound(element).includes(name));
      const element = pattern.elements[index];

      return element === null || element === undefined
        ? null
        : this.taken(
            module,
            element,
            this.elementAt(module, value, index, environment, hops),
            name,
            environment,
            hops,
          );
    }

    return pattern.type === "ObjectPattern"
      ? this.destructured(module, pattern, value, name, environment, hops)
      : null;
  }

  private destructured(
    module: Module,
    pattern: Node,
    value: Node,
    name: string,
    environment: Environment,
    hops: number,
  ): Bound | null {
    if (pattern.type !== "ObjectPattern") return null;

    const rows = this.rowsOf(module, value, environment, hops + 1);

    if (rows !== null) {
      const bound = new Map<string, Bound>();

      this.bindPattern(pattern, { kind: "row", read: rows }, bound);

      return bound.get(name) ?? null;
    }

    for (const property of pattern.properties) {
      if (property.type === "Property" && namesBound(property.value).includes(name)) {
        const key = keyName(property.key) ?? "";

        return (
          this.memberAnswered({ module, node: value }, key, environment, hops + 1) ??
          this.heldBy(module, value, environment, hops + 1)
        );
      }
    }

    return null;
  }

  private memberAnswered(
    { module, node: wrapped }: Placed,
    key: string,
    environment: Environment,
    hops: number,
  ): Bound | null {
    const node = awaited(wrapped);

    if (hops > MAX_HOPS) return null;

    if (node.type === "ObjectExpression") {
      const member = this.writes.source.propertyAt({ module, node }, key);

      return member === null
        ? null
        : this.heldBy(member.module, member.node, environment, hops + 1);
    }

    const callee =
      node.type === "CallExpression" ? this.writes.source.functionOf(module, node.callee) : null;

    if (callee === null) return null;

    const inside = this.passed(module, node, callee.node, environment, hops);

    for (const result of resultsOf(callee.node)) {
      const held = this.memberAnswered(
        { module: callee.module, node: result },
        key,
        inside,
        hops + 1,
      );

      if (held !== null) return held;
    }

    return null;
  }

  private elementAt(
    module: Module,
    value: Node,
    index: number,
    environment: Environment,
    hops: number,
  ): Node {
    const node = awaited(value);

    if (node.type !== "CallExpression") return node;

    const [first] = node.arguments;

    if (first === undefined || this.rowsOf(module, node, environment, hops + 1) !== null) {
      return node;
    }

    const list = this.writes.source.valueOf(module, first)?.node ?? first;

    return list.type === "ArrayExpression" ? (list.elements[index] ?? node) : node;
  }
}
