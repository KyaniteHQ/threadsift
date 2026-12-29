import {
  childrenOf,
  isFunction,
  keyName,
  memberName,
  resultsOf,
  textOf,
  unwrapped,
} from "./source-model.ts";
import type { FunctionNode, Module, Node, Placed } from "./source-model.ts";
import {
  GUARDS,
  constantCondition,
  finding,
  has,
  isNothing,
  sqlAround,
  step,
} from "./source-writes.ts";
import type { Batch, SourceWrites, Table, Through, Write } from "./source-writes.ts";

const RESTORES = "restores";

const BACKUP_REGISTRY = "BACKUP_TABLES";

const STATE = "state";

const FILES = "files";

const COMPARED_WITH = /(?:=|\bin|\bis|[(,])\s*$/u;

const ONLY_EQUALITY = /^(?:\s|=|\(|\)|,|\d|\b(?:and|or|in|is)\b)*$/u;

const NAMES_ONE_COLUMN: ReadonlySet<string> = new Set([
  "eq",
  "inArray",
  "among",
  "amongJson",
  "isNotNull",
]);

const SELECTS = /\bselect\b/iu;

const CONTINUES = /^(?:then|catch|finally)$/u;

const EACH = /^(?:map|flatMap)$/u;

const WRITES = /writes?$/iu;

const HOLDS = /^(?:holds|guard)$/u;

const REFUSABLE = /^:\s*Promise<.*(?:\bboolean\b|\|\s*null\b)/su;

const FOLLOWS = /\bchanges\(\)\s*>\s*0/u;

export const NAMES_CLAIM = /:.*(?:Claim|Lease|Session)\w*\b/su;

const JOBS = "jobs";

const IDENTITY = "database_identity";

export const JOB_CLAIM = `${JOBS}.attempts`;

const SAFE_TO_ASK: Readonly<Record<Write["operation"], ReadonlyArray<string>>> = {
  insert: [RESTORES],
  update: [RESTORES, JOB_CLAIM],
  delete: [RESTORES, JOB_CLAIM, IDENTITY],
};

const HOLDS_WRITE = /^(?:where|select|onConflictDoUpdate)$/u;

const TAKES_THE_RESULT = /^(?:map|flatMap|filter|then|catch|finally|batch)$/u;

const EVERY_PROMISE = /^(?:all|allSettled|any|race)$/u;

const MAX_DEPTH = 6;

interface Alone extends Placed {
  readonly write: Write;
}

type Columns = ReadonlyArray<{ readonly table: Table; readonly column: string }>;

function keepsToKey(columns: Columns): boolean {
  const [first] = columns;

  return (
    first === undefined ||
    first.table.keys.some((key) =>
      columns.every(({ table, column }) => table === first.table && key.includes(column)),
    )
  );
}

function overtakable(write: Write): string {
  return `this ${write.operation} of ${write.table?.variable ?? "a table"} lands whatever changed since its inputs were read; name the revision, claim, state or session it relies on in the statement or in a guard, or wrap it in evenIfOvertaken() when it is right in every case`;
}

function isCondition(branch: Node): boolean {
  return branch.type !== "ObjectExpression";
}

function isOff(branch: Node): boolean {
  return constantCondition(branch) || isNothing(branch);
}

function isWithoutWrites(result: Node): boolean {
  return (
    result.type === "ObjectExpression" &&
    result.properties.some(
      (property) =>
        property.type === "Property" &&
        keyName(property.key) === "writes" &&
        property.value.type === "ArrayExpression" &&
        property.value.elements.length === 0,
    )
  );
}

export class WriteFindings {
  private readonly writes: SourceWrites;
  private readonly backedUp: ReadonlySet<string>;
  private loneWrites: ReadonlyArray<Alone> | null = null;
  private madeBatches: ReadonlyArray<Batch & Placed> | null = null;

  constructor(writes: SourceWrites) {
    this.writes = writes;
    this.backedUp = this.backupTables();
  }

  all(): ReadonlyArray<string> {
    return [
      ...new Set([
        ...this.unconditional(),
        ...this.withoutHold(),
        ...this.constantGuards(),
        ...this.ignoredRefusals(),
      ]),
    ].toSorted();
  }

  absent(): ReadonlyArray<string> {
    return [
      ...this.writes.absent(),
      ...(this.backedUp.size === 0 ? [`the tables of ${BACKUP_REGISTRY}`] : []),
      ...[RESTORES, JOBS, IDENTITY].flatMap((name) =>
        this.writes.knows(name) ? [] : [`the table ${name}`],
      ),
    ];
  }

  private backupTables(): ReadonlySet<string> {
    const names = new Set<string>();

    const add = (module: Module, node: Node | null): void => {
      if (node?.type !== "ObjectExpression") return;

      for (const property of node.properties) {
        if (property.type === "Property") names.add(keyName(property.key) ?? "");
        else {
          const value = this.writes.source.valueOf(module, property.argument);

          if (value !== null) add(value.module, value.node);
        }
      }
    };

    for (const module of this.writes.source.modules.values()) {
      const node = module.held.get(BACKUP_REGISTRY);

      if (node?.type === "VariableDeclarator" && node.init !== null) {
        add(module, unwrapped(node.init));
      }
    }

    return names;
  }

  private keyColumns(placed: Placed, through: Through, depth = 0): Columns | null {
    const { module } = placed;
    const node = unwrapped(placed.node);
    const next = (part: Node): Columns | null =>
      this.keyColumns({ module, node: part }, through, depth + 1);
    const only = (value: Node | undefined): Columns | null => {
      const column = value === undefined ? null : this.writes.columnOf(module, value);

      return column === null ? null : [column];
    };

    if (depth > MAX_DEPTH) return null;

    if (isOff(node)) return [];

    if (node.type === "CallExpression" && this.writes.isMarked(module, node)) return null;

    if (node.type === "SpreadElement") return next(node.argument);

    if (node.type === "ArrayExpression") {
      return this.together(node.elements.map((part) => (part === null ? [] : next(part))));
    }

    if (node.type === "ConditionalExpression") {
      return isOff(node.consequent) || isOff(node.alternate)
        ? null
        : this.loosest([next(node.consequent), next(node.alternate)]);
    }

    if (node.type === "LogicalExpression") {
      return node.operator === "&&" ? null : this.loosest([next(node.left), next(node.right)]);
    }

    const value = this.writes.source.valueOf(module, node);

    if (value !== null) return this.keyColumns(value, through, depth + 1);

    const given = this.writes.given(through, { module, node });

    if (given === "nothing") return [];

    if (given !== null) return this.keyColumns(given, through, depth + 1);

    if (node.type === "Identifier") return this.fromCallers({ module, node }, depth);

    if (node.type === "TaggedTemplateExpression") {
      return ONLY_EQUALITY.test(node.quasi.quasis.map((part) => part.value.raw).join(" ")) &&
        !node.quasi.expressions.some((part) => this.selects(module, part))
        ? this.together(
            sqlAround(node)
              .filter(({ before }, index) => index === 0 || !COMPARED_WITH.test(before))
              .map((part) => only(part.value) ?? next(part.value)),
          )
        : null;
    }

    if (node.type !== "CallExpression") return null;

    const name = this.writes.operatorOf(module, node) ?? "";

    if (name === "and" || name === "or") {
      const parts = node.arguments.map((part) => next(part));

      return name === "or" ? this.loosest(parts) : this.together(parts);
    }

    if (NAMES_ONE_COLUMN.has(name)) {
      return node.arguments.some((part) => this.selects(module, part))
        ? null
        : (only(node.arguments[0]) ?? only(node.arguments[1]));
    }

    const callee = this.writes.source.functionOf(module, node.callee);

    if (callee === null) return null;

    const inside = [...through, { callable: callee.node, call: { module, node } }];

    return this.loosest(
      resultsOf(callee.node).map((result) =>
        this.keyColumns({ module: callee.module, node: result }, inside, depth + 1),
      ),
    );
  }

  private fromCallers({ module, node }: Placed, depth: number): Columns | null {
    const held = this.writes.source.named(module, node);

    if (held?.kind !== "parameter") return null;

    return this.loosest(
      this.writes.source.callsOf(held.node).flatMap(({ module: at, node: call }) => {
        const through = [{ callable: held.node, call: { module: at, node: call } }];
        const given = this.writes.given(through, { module, node });

        if (given === null) return [];

        return [given === "nothing" ? [] : this.keyColumns(given, through, depth + 1)];
      }),
    );
  }

  private loosest(parts: ReadonlyArray<Columns | null>): Columns | null {
    return parts.find((part) => part !== null && keepsToKey(part)) ?? this.together(parts, null);
  }

  private selects(module: Module, wrapped: Node): boolean {
    const node = unwrapped(wrapped);
    const maker =
      node.type === "CallExpression" ? this.writes.source.functionOf(module, node.callee) : null;
    const held = this.writes.source.valueOf(module, node);

    return [{ module, node }, held, maker].some(
      (placed) => placed !== null && SELECTS.test(textOf(placed)),
    );
  }

  private together(
    parts: ReadonlyArray<Columns | null>,
    empty: Columns | null = [],
  ): Columns | null {
    if (parts.length === 0) return empty;

    return parts.some((part) => part === null) ? null : parts.flatMap((part) => part ?? []);
  }

  namesOnlyKey(condition: Placed, through: Through): boolean {
    const columns = this.keyColumns(condition, through);

    return columns !== null && keepsToKey(columns);
  }

  private asks(write: Write, name: "where" | "setWhere"): boolean {
    const asked = step(write, name === "where" ? name : "onConflictDoUpdate");

    if (asked === null) return false;

    const condition =
      name === "where"
        ? { module: asked.module, node: asked.value }
        : this.writes.source.propertyAt({ module: asked.module, node: asked.value }, name);

    return condition !== null && !this.namesOnlyKey(condition, write.through);
  }

  private isConditional(write: Write): boolean {
    if (write.table?.name === GUARDS) return true;

    if (write.operation !== "insert") return this.asks(write, "where");

    return (
      has(write, "select") || has(write, "onConflictDoNothing") || this.asks(write, "setWhere")
    );
  }

  private alone(): ReadonlyArray<Alone> {
    this.loneWrites ??= [...this.findAlone()];

    return this.loneWrites;
  }

  private *findAlone(): Generator<Alone> {
    const { source } = this.writes;

    const starts = [
      ...source.nodesOf("AwaitExpression"),
      ...source.nodesOf("UnaryExpression"),
      ...source.nodesOf("FunctionDeclaration"),
      ...source.nodesOf("FunctionExpression"),
      ...source.nodesOf("ArrowFunctionExpression"),
    ];

    for (const { module, node } of starts) {
      const awaited =
        node.type === "AwaitExpression" || node.type === "UnaryExpression" ? [node.argument] : [];
      const returned =
        isFunction(node) && (this.writes.runs({ module, node }) || this.isHandedOver(node))
          ? resultsOf(node)
          : [];

      for (const statement of [...awaited, ...returned]) {
        for (const started of this.startedBy({ module, node: statement })) {
          const write = this.writes.writeOf(started.module, started.node);

          if (write !== null) yield { ...started, write };
        }
      }
    }
  }

  private startedBy(placed: Placed, seen = new Set<Node>(), listed = false): ReadonlyArray<Placed> {
    const { module } = placed;
    const { source } = this.writes;
    const node = unwrapped(placed.node);
    const all = (parts: ReadonlyArray<Node | null | undefined>): ReadonlyArray<Placed> =>
      parts.flatMap((part) => (part ? this.startedBy({ module, node: part }, seen, listed) : []));

    if (seen.has(node)) return [];

    seen.add(node);

    if (node.type === "ConditionalExpression") return all([node.consequent, node.alternate]);

    if (node.type === "LogicalExpression") return all([node.left, node.right]);

    if (node.type === "ArrayExpression") return listed ? all(node.elements) : [];

    if (node.type === "SpreadElement") return all([node.argument]);

    if (node.type === "Identifier") {
      const value = source.valueOf(module, node);
      const loop = this.listedIn(module, node);

      return [value, ...source.assignedTo(module, node), ...source.pushedOnto(module, node)]
        .filter((each) => each !== null)
        .flatMap((each) => this.startedBy(each, seen, listed))
        .concat(loop === null ? [] : this.startedBy(loop, seen, true));
    }

    if (node.type !== "CallExpression") return [];

    if (this.writes.writeOf(module, node) !== null) return [{ module, node }];

    const passed = this.writes.passedOn(module, node);

    if (passed !== null) return this.writes.isMarked(module, node) ? [] : all([passed]);

    const method = memberName(node.callee) ?? "";
    const { callee } = node;

    if (EVERY_PROMISE.test(method)) {
      const [list] = node.arguments;

      return list === undefined ? [] : this.startedBy({ module, node: list }, seen, true);
    }

    if (CONTINUES.test(method) && callee.type === "MemberExpression") return all([callee.object]);

    if (!listed || !EACH.test(method)) return [];

    const [each] = node.arguments;
    const maker =
      each === undefined
        ? null
        : isFunction(each)
          ? { module, node: each }
          : source.functionOf(module, each);

    return maker === null
      ? []
      : resultsOf(maker.node).flatMap((result) =>
          this.startedBy({ module: maker.module, node: result }, seen, listed),
        );
  }

  private listedIn(module: Module, node: Node): Placed | null {
    const held = this.writes.source.named(module, node);
    const declared = held === null ? null : this.writes.source.parentOf(held.node);
    const loop = declared === null ? null : this.writes.source.parentOf(declared);

    return held !== null && loop?.type === "ForOfStatement" && loop.left === declared
      ? { module: held.module, node: loop.right }
      : null;
  }

  private isHandedOver(node: FunctionNode): boolean {
    const call = this.writes.source.parentOf(node);

    return (
      call?.type === "CallExpression" &&
      call.callee !== node &&
      !TAKES_THE_RESULT.test(
        memberName(call.callee) ?? (call.callee.type === "Identifier" ? call.callee.name : ""),
      )
    );
  }

  private batches(): ReadonlyArray<Batch & Placed> {
    this.madeBatches ??= [...this.findBatches()];

    return this.madeBatches;
  }

  private *findBatches(): Generator<Batch & Placed> {
    for (const { module, node } of this.writes.source.nodesOf("CallExpression")) {
      const batch = this.writes.batchOf(module, node);

      if (batch !== null) yield { module, node, ...batch };
    }
  }

  private *unconditional(): Generator<string> {
    for (const { module, node, write } of this.alone()) {
      if (!write.excused && !this.isConditional(write)) {
        yield finding({ module, node }, overtakable(write));
      }
    }

    for (const { module, node, guards, statements } of this.batches()) {
      if (guards.some((guard) => !this.writes.isHeldBy(RESTORES, guard))) continue;

      const isLate =
        guards.length === 0 || this.waitedBefore(node) || this.holdsClaim(module, node);

      for (const statement of statements) {
        const { writes, awaited } = this.writes.elementsOf({ module, node: statement });

        for (const part of guards.length > 0 ? [] : this.unfollowed({ module, node: statement })) {
          yield finding(
            { module, node: part },
            "these writes are built where this check cannot follow them, and they land without a guard; run them through guardedBatch with the condition they rely on",
          );
        }

        for (const write of writes) {
          if (guards.length > 0 && write.table?.name === RESTORES) continue;

          if (!isLate && !this.movesState(write)) continue;

          if (!write.excused && !this.isConditional(write)) {
            yield finding(
              write.module === module ? { module, node: write.node } : { module, node },
              overtakable(write),
            );
          }
        }

        for (const read of isLate ? awaited : []) {
          yield finding(
            { module, node: read },
            "these writes were made from an earlier read and land whatever changed since; run them through guardedBatch with the revision, claim or lease they rely on",
          );
        }
      }
    }
  }

  private unfollowed(placed: Placed): ReadonlyArray<Node> {
    const { module } = placed;
    const node = unwrapped(placed.node);

    if (node.type === "ArrayExpression") {
      return node.elements.flatMap((element) =>
        element?.type === "SpreadElement"
          ? this.unfollowed({ module, node: element.argument })
          : [],
      );
    }

    const { writes, slots, awaited } = this.writes.elementsOf({ module, node });

    return node.type === "MemberExpression" &&
      WRITES.test(memberName(node) ?? "") &&
      writes.length + slots.length + awaited.length === 0 &&
      this.writes.source.valueOf(module, node) === null
      ? [node]
      : [];
  }

  private movesState(write: Write): boolean {
    return (
      write.operation === "update" &&
      (this.writes.changedColumns(write)?.columns ?? []).some(({ name }) => name === STATE)
    );
  }

  private outermost(node: Node): FunctionNode | null {
    const { source } = this.writes;
    let owner = source.functionAround(node);

    while (owner !== null && owner.type !== "FunctionDeclaration") {
      const outer = source.functionAround(owner);

      if (outer === null) break;

      owner = outer;
    }

    return owner;
  }

  private waitedBefore(call: Node): boolean {
    const visit = (node: Node): boolean => {
      if (node.start >= call.start) return false;

      if (node.type === "AwaitExpression" && node.end <= call.start) return true;

      if (isFunction(node) && node.end <= call.start) return false;

      return childrenOf(node).some((child) => visit(child));
    };
    const owner = this.outermost(call);

    return owner?.body !== undefined && owner.body !== null && visit(owner.body);
  }

  private holdsClaim(module: Module, call: Node): boolean {
    const owner = this.outermost(call);

    return (owner?.params ?? []).some((parameter) =>
      NAMES_CLAIM.test(textOf({ module, node: parameter })),
    );
  }

  needsHold(write: Write): boolean {
    if (!this.backedUp.has(write.table?.name ?? "")) return false;

    const condition = step(write, "where");

    return (
      write.operation === "insert" ||
      condition === null ||
      !this.readsState(write.table, { module: condition.module, node: condition.value })
    );
  }

  private readsState(
    table: Table | null,
    { module, node }: Placed,
    seen = new Set<Node>(),
  ): boolean {
    const column = this.writes.columnOf(module, node);

    if (column !== null) return column.column === STATE && column.table === table;

    const held = this.writes.source.named(module, node);

    if (held?.kind === "value" && !seen.has(held.node)) {
      seen.add(held.node);

      return this.readsState(table, held, seen);
    }

    return childrenOf(node).some((child) => this.readsState(table, { module, node: child }, seen));
  }

  private *withoutHold(): Generator<string> {
    if (this.backedUp.size === 0) return;

    const found = [
      ...this.alone().map(({ module, node, write }) => ({ at: { module, node }, write })),
      ...this.batches().flatMap(({ module, node, guards, statements }) =>
        this.withoutOwnHold(
          statements.flatMap(
            (statement) => this.writes.elementsOf({ module, node: statement }).writes,
          ),
        )
          .filter((write) => !guards.some((guard) => this.asksHold(write, guard)))
          .map((write) => ({ at: { module, node }, write })),
      ),
    ];
    const reported = new Set<Node>();

    for (const { at, write } of found) {
      if (
        !reported.has(at.node) &&
        this.needsHold(write) &&
        this.withoutOwnHold([write]).length > 0
      ) {
        reported.add(at.node);

        yield finding(
          at,
          `this ${write.operation} of ${write.table?.variable ?? ""} can land in a library that a Restore is filling; write it through heldBatch or a guard that asks holdsNoRestore`,
        );
      }
    }
  }

  private asksHold({ operation }: Write, condition: Placed, through: Through = []): boolean {
    return this.writes.asksAny(SAFE_TO_ASK[operation], condition, through);
  }

  withoutOwnHold(writes: ReadonlyArray<Write>): ReadonlyArray<Write> {
    let held = false;

    return writes.filter((write) => {
      const conditions = write.steps
        .filter(({ name }) => HOLDS_WRITE.test(name))
        .flatMap(({ module, node }) => node.arguments.map((part) => ({ module, node: part })));

      held =
        conditions.some((part) => this.asksHold(write, part, write.through)) ||
        (held && conditions.some((part) => this.followsOn(part, write.through)));

      return !held;
    });
  }

  private followsOn(placed: Placed, through: Through, depth = 0): boolean {
    const { module, node } = placed;

    if (depth > MAX_DEPTH) return false;

    if (node.type === "TaggedTemplateExpression" && FOLLOWS.test(textOf(placed))) return true;

    const value = this.writes.source.valueOf(module, node) ?? this.writes.given(through, placed);

    if (value !== null && value !== "nothing") return this.followsOn(value, through, depth + 1);

    return childrenOf(node).some((child) =>
      this.followsOn({ module, node: child }, through, depth),
    );
  }

  *run(): Generator<Alone & Pick<Batch, "guards">> {
    for (const alone of this.alone()) yield { ...alone, guards: [] };

    for (const { module, node, guards, statements } of this.batches()) {
      for (const statement of statements) {
        for (const write of this.writes.elementsOf({ module, node: statement }).writes) {
          yield { module, node, write, guards };
        }
      }
    }
  }

  private *constantGuards(): Generator<string> {
    const problem =
      "this guard always holds, so the write lands whatever changed since its inputs were read; pass the condition it relies on, or leave the guard out";

    for (const { module, node } of this.writes.source.nodesOf("Property")) {
      if (node.type !== "Property" || this.isBound(node)) continue;

      if (HOLDS.test(keyName(node.key) ?? "") && this.isConstant({ module, node: node.value })) {
        yield finding({ module, node }, problem);

        continue;
      }

      const held = isFunction(node.value)
        ? { module, node: node.value }
        : this.writes.source.functionOf(module, node.value);
      const results = held === null ? [] : resultsOf(held.node);

      if (
        held !== null &&
        results.length > 0 &&
        results.every((result) => this.isConstant({ module: held.module, node: result })) &&
        (HOLDS.test(keyName(node.key) ?? "") || !this.writesNothing(node))
      ) {
        yield finding({ module, node }, problem);
      }
    }

    for (const { module, node } of this.writes.source.nodesOf("CallExpression")) {
      if (
        this.writes
          .conditionsGiven(module, node)
          .some(
            (part) => this.isConstant(part) || this.switchedOff(part.module, part.node).length > 0,
          )
      ) {
        yield finding({ module, node }, problem);
      }

      const write = node.type === "CallExpression" ? this.writes.writeOf(module, node) : null;
      const condition = write === null ? null : step(write, "where");

      if (condition !== null) {
        for (const part of this.switchedOff(condition.module, condition.value)) {
          yield finding({ module: condition.module, node: part }, problem);
        }
      }
    }
  }

  private writesNothing(property: Node): boolean {
    const owner = this.writes.source.parentOf(property);

    return (
      owner?.type === "ObjectExpression" &&
      owner.properties.some((other) => {
        const results =
          other.type === "Property" && isFunction(other.value) ? resultsOf(other.value) : [];

        return results.length > 0 && results.every((result) => isWithoutWrites(unwrapped(result)));
      })
    );
  }

  private isBound(property: Node): boolean {
    return this.writes.source.parentOf(property)?.type !== "ObjectExpression";
  }

  private isConstant({ module, node }: Placed, depth = 0): boolean {
    if (constantCondition(node)) return true;

    const { source } = this.writes;
    const value = source.valueOf(module, node);

    if (depth > MAX_DEPTH) return false;

    if (value !== null) return this.isConstant(value, depth + 1);

    const maker = node.type === "CallExpression" ? source.functionOf(module, node.callee) : null;
    const results = maker === null ? [] : resultsOf(maker.node);

    return (
      maker !== null &&
      results.length > 0 &&
      results.every((result) => this.isConstant({ module: maker.module, node: result }, depth + 1))
    );
  }

  private switchedOff(module: Module, wrapped: Node, asks = true): ReadonlyArray<Node> {
    const node = unwrapped(wrapped);

    if (isFunction(node)) return [];

    const held = asks ? this.writes.source.valueOf(module, node) : null;

    if (held !== null) {
      return held.node !== node && this.switchedOff(held.module, held.node).length > 0
        ? [node]
        : [];
    }

    if (node.type === "CallExpression" && this.writes.operatorOf(module, node) === "or") {
      return node.arguments.flatMap((part) =>
        part.type === "ConditionalExpression" ? [] : this.switchedOff(module, part, asks),
      );
    }

    const joins =
      node.type === "TaggedTemplateExpression" ||
      node.type === "TemplateLiteral" ||
      node.type === "LogicalExpression" ||
      (node.type === "CallExpression" && this.writes.operatorOf(module, node) === "and");

    return [
      ...((node.type === "ConditionalExpression" &&
        ((isOff(node.consequent) && isCondition(node.alternate)) ||
          (isOff(node.alternate) && isCondition(node.consequent)))) ||
      (asks && node.type === "LogicalExpression" && node.operator === "&&")
        ? [node]
        : []),
      ...childrenOf(node).flatMap((child) => this.switchedOff(module, child, asks && joins)),
    ];
  }

  private answersRefusal(module: Module, call: Node, seen = new Set<Node>()): boolean {
    if (call.type !== "CallExpression" || seen.has(call)) return false;

    seen.add(call);

    const callee = this.writes.source.functionOf(module, call.callee);
    const write = this.writes.writeOf(module, call);
    const passed = this.writes.passedOn(module, call);

    if (write === null && passed !== null) {
      return (
        !this.writes.isMarked(module, call) && this.answersRefusal(module, unwrapped(passed), seen)
      );
    }

    if (write !== null) return this.canRefuse(write);

    const type = callee?.node.returnType;
    const batch = this.writes.batchOf(module, call);

    if (batch !== null) {
      if (batch.guards.some((guard) => !this.writes.isHeldBy(RESTORES, guard))) {
        return this.givesNothing(module, call);
      }

      const writes = batch.statements
        .flatMap((statement) => this.writes.elementsOf({ module, node: statement }).writes)
        .filter(({ table }) => table?.name !== GUARDS);

      return writes.length > 0 && writes.every((each) => this.canRefuse(each));
    }

    if (callee !== null && (type === null || type === undefined)) {
      const results = resultsOf(callee.node).map((result) => unwrapped(result));

      return (
        results.length > 0 &&
        results.every((result) => this.answersRefusal(callee.module, result, seen))
      );
    }

    return (
      callee !== null &&
      type !== null &&
      type !== undefined &&
      /^:\s*Promise<boolean>/u.test(textOf({ module: callee.module, node: type })) &&
      this.writes.tablesNamed(callee).size > 0
    );
  }

  private canRefuse(write: Write): boolean {
    const changed = this.writes.changedColumns(write);

    return (
      !write.excused &&
      this.isConditional(write) &&
      (changed !== null || write.operation === "delete" || has(write, "returning"))
    );
  }

  private givesNothing(module: Module, call: Node, depth = 0): boolean {
    const callee =
      call.type === "CallExpression" ? this.writes.source.functionOf(module, call.callee) : null;

    if (callee === null || depth > MAX_DEPTH) return false;

    const type = callee.node.returnType;

    if (type !== null && type !== undefined) {
      return REFUSABLE.test(textOf({ module: callee.module, node: type }));
    }

    return resultsOf(callee.node).some((result) =>
      this.givesNothing(callee.module, unwrapped(result), depth + 1),
    );
  }

  private isUsed(node: Node, declared: Node & { readonly name: string }): boolean {
    if (node.type === "Identifier") return node !== declared && node.name === declared.name;

    if (node.type === "UnaryExpression" && node.operator === "void") {
      return node.argument.type !== "Identifier" && this.isUsed(node.argument, declared);
    }

    return childrenOf(node).some((child) => this.isUsed(child, declared));
  }

  private answersAfter(owner: FunctionNode, statement: Node, module: Module): boolean {
    const block = this.writes.source.parentOf(statement);
    const siblings = block?.type === "BlockStatement" ? childrenOf(block) : [];
    const following = siblings.slice(siblings.indexOf(statement) + 1);

    if (following[0]?.type === "ThrowStatement") return false;

    const type = owner.returnType;

    if (
      type !== null &&
      type !== undefined &&
      /^:\s*Promise<void>/u.test(textOf({ module, node: type }))
    ) {
      return following.some((each) => this.removesFiles(each));
    }

    return resultsOf(owner).some(
      (result) =>
        result.start > statement.end && !this.isKnownBefore({ module, node: result }, statement),
    );
  }

  private removesFiles(node: Node): boolean {
    return (
      (node.type === "MemberExpression" &&
        memberName(node) === "delete" &&
        (memberName(node.object) ?? (node.object.type === "Identifier" ? node.object.name : "")) ===
          FILES) ||
      childrenOf(node).some((child) => this.removesFiles(child))
    );
  }

  private isKnownBefore({ module, node }: Placed, statement: Node): boolean {
    const held = node.type === "Identifier" ? this.writes.source.named(module, node) : null;

    return (
      held?.node.type === "VariableDeclarator" &&
      held.node.init?.type === "AwaitExpression" &&
      held.node.end < statement.start
    );
  }

  private *ignoredRefusals(): Generator<string> {
    const problem =
      "this write may match no row, and the function answers as if it had landed; use its result, or wrap it in evenIfOvertaken() when the answer is right either way";

    for (const { module, node } of this.writes.source.nodesOf("CallExpression")) {
      if (node.type !== "CallExpression" || memberName(node.callee) !== "then") continue;

      const [next] = node.arguments;
      const call = node.callee.type === "MemberExpression" ? unwrapped(node.callee.object) : node;

      if (
        isFunction(next) &&
        next.params.length === 0 &&
        resultsOf(next).length > 0 &&
        this.answersRefusal(module, call)
      ) {
        yield finding({ module, node }, problem);
      }
    }

    for (const { module, node } of this.writes.source.nodesOf("VariableDeclarator")) {
      if (node.type !== "VariableDeclarator" || node.init?.type !== "AwaitExpression") continue;

      const owner = this.writes.source.functionAround(node);

      if (
        owner !== null &&
        node.id.type === "Identifier" &&
        this.answersRefusal(module, unwrapped(node.init.argument)) &&
        !this.isUsed(owner, node.id)
      ) {
        yield finding({ module, node }, problem);
      }
    }

    for (const { module, node } of this.writes.source.nodesOf("ExpressionStatement")) {
      if (node.type !== "ExpressionStatement" || node.expression.type !== "AwaitExpression") {
        continue;
      }

      const waited = unwrapped(node.expression.argument);
      const call = this.writes.source.valueOf(module, waited)?.node ?? waited;
      const owner = this.writes.source.functionAround(node);

      if (
        owner !== null &&
        this.answersRefusal(module, call) &&
        this.answersAfter(owner, node, module)
      ) {
        yield finding({ module, node }, problem);
      }
    }
  }
}
