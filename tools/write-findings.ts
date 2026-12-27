import {
  childrenOf,
  isFunction,
  keyName,
  memberName,
  propertyOf,
  resultsOf,
  textOf,
  unwrapped,
} from "./source-model.ts";
import type { FunctionNode, Module, Node, Placed } from "./source-model.ts";
import {
  GUARDS,
  calleeName,
  constantCondition,
  finding,
  has,
  sqlAround,
  step,
} from "./source-writes.ts";
import type { SourceWrites, Table, Write } from "./source-writes.ts";

export const RESTORES = "restores";

const BACKUP_REGISTRY = "BACKUP_TABLES";

const REVISION = "revision";

const STATE = "state";

const KEY_EQUALITY = /^\s*(?:=|in)\s*$/u;

const MAX_DEPTH = 6;

type Columns = ReadonlyArray<{ readonly table: Table; readonly column: string }>;

function conditionOf(write: Write): (Placed & { readonly value: Node }) | null {
  return step(write, "where");
}

function overtakable(write: Write): string {
  return `this ${write.operation} of ${write.table?.variable ?? "a table"} lands whatever changed since its inputs were read; name the revision, claim, state or session it relies on in the statement or in a guard, or wrap it in evenIfOvertaken() when it is right in every case`;
}

function isOff(branch: Node): boolean {
  return constantCondition(branch) || (branch.type === "Identifier" && branch.name === "undefined");
}

export class WriteFindings {
  private readonly writes: SourceWrites;
  private readonly backedUp: ReadonlySet<string>;

  constructor(writes: SourceWrites) {
    this.writes = writes;
    this.backedUp = this.backupTables();
  }

  all(): ReadonlyArray<string> {
    return [
      ...new Set([
        ...this.unconditional(),
        ...this.withoutHold(),
        ...this.withoutRevision(),
        ...this.constantGuards(),
        ...this.ignoredRefusals(),
      ]),
    ].toSorted();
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

  private keyColumns(module: Module, wrapped: Node, depth = 0): Columns | null {
    const node = unwrapped(wrapped);
    const only = (value: Node | undefined): Columns | null => {
      const column = value === undefined ? null : this.writes.columnOf(module, value);

      return column === null ? null : [column];
    };

    if (depth > MAX_DEPTH) return null;

    if (constantCondition(node)) return [];

    if (node.type === "LogicalExpression" && node.operator === "??") {
      return this.keyColumns(module, node.left, depth + 1);
    }

    if (node.type === "Identifier") {
      const value = this.writes.source.valueOf(module, node);

      return value === null ? null : this.keyColumns(value.module, value.node, depth + 1);
    }

    if (node.type === "TaggedTemplateExpression") {
      const [left, right, ...rest] = sqlAround(node);

      if (left === undefined || rest.length > 0 || left.before.trim() !== "") return null;

      if (right === undefined) {
        return left.after.trim() === "" ? this.keyColumns(module, left.value, depth + 1) : null;
      }

      return KEY_EQUALITY.test(left.after) && right.after.trim() === "" ? only(left.value) : null;
    }

    if (node.type !== "CallExpression") return null;

    const name = calleeName(node);

    if (name === "and") {
      const parts = node.arguments.map((part) => this.keyColumns(module, part, depth + 1));

      return parts.some((part) => part === null) ? null : parts.flatMap((part) => part ?? []);
    }

    if (name === "eq" || name === "inArray" || name === "among") return only(node.arguments[0]);

    const callee = this.writes.source.functionOf(module, node.callee);
    const [result, ...others] = callee === null ? [] : resultsOf(callee.node);

    return callee === null || result === undefined || others.length > 0
      ? null
      : this.keyColumns(callee.module, result, depth + 1);
  }

  private namesOnlyKey({ module, value }: { module: Module; value: Node }): boolean {
    const columns = this.keyColumns(module, value);

    if (columns === null) return false;

    const [first] = columns;

    return (
      first === undefined ||
      first.table.keys.some((key) =>
        columns.every(({ table, column }) => table === first.table && key.includes(column)),
      )
    );
  }

  private isConditional(write: Write): boolean {
    if (write.operation !== "insert") {
      const condition = conditionOf(write);

      return condition !== null && !this.namesOnlyKey(condition);
    }

    const replaced = step(write, "onConflictDoUpdate");

    return (
      has(write, "select") ||
      has(write, "onConflictDoNothing") ||
      (replaced !== null && propertyOf(replaced.value, "setWhere") !== null)
    );
  }

  private *alone(): Generator<Placed & { readonly write: Write }> {
    const { source } = this.writes;

    const starts = [
      ...source.nodesOf("AwaitExpression"),
      ...source.nodesOf("FunctionDeclaration"),
      ...source.nodesOf("FunctionExpression"),
      ...source.nodesOf("ArrowFunctionExpression"),
    ];

    for (const { module, node } of starts) {
      const awaited = node.type === "AwaitExpression" ? [node.argument] : [];
      const returned =
        isFunction(node) && this.writes.runs({ module, node }) ? resultsOf(node) : [];

      for (const started of [...awaited, ...returned]) {
        for (const statement of this.branches(started)) {
          const write = this.writes.writeOf(module, statement);

          if (write !== null) yield { module, node: statement, write };
        }
      }
    }
  }

  private branches(wrapped: Node): ReadonlyArray<Node> {
    const node = unwrapped(wrapped);

    if (node.type === "ConditionalExpression") {
      return [...this.branches(node.consequent), ...this.branches(node.alternate)];
    }

    return node.type === "LogicalExpression"
      ? [...this.branches(node.left), ...this.branches(node.right)]
      : [node];
  }

  private *batches(): Generator<
    Placed & { readonly guarded: boolean; readonly statements: ReadonlyArray<Node> }
  > {
    for (const { module, node } of this.writes.source.nodesOf("CallExpression")) {
      const batch = this.writes.batchOf(module, node);

      if (batch !== null) yield { module, node, ...batch };
    }
  }

  private *unconditional(): Generator<string> {
    for (const { module, node, write } of this.alone()) {
      if (!this.isConditional(write)) yield finding({ module, node }, overtakable(write));
    }

    for (const { module, node, guarded, statements } of this.batches()) {
      if (guarded) continue;

      for (const statement of statements) {
        for (const write of this.writes.elementsOf({ module, node: statement }).writes) {
          if (!write.excused && !this.isConditional(write)) {
            yield finding(
              write.module === module ? { module, node: write.node } : { module, node },
              overtakable(write),
            );
          }
        }

        for (const awaited of this.writes.elementsOf({ module, node: statement }).awaited) {
          yield finding(
            { module, node: awaited },
            "these writes were made from an earlier read and land whatever changed since; run them through guardedBatch with the revision, claim or lease they rely on",
          );
        }
      }
    }
  }

  private needsHold(write: Write): boolean {
    if (write.operation === "delete" || !this.backedUp.has(write.table?.name ?? "")) return false;

    const condition = conditionOf(write);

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
      ...Array.from(this.alone(), ({ module, node, write }) => ({ module, node, all: [write] })),
      ...Array.from(this.batches(), ({ module, node, statements }) => ({
        module,
        node,
        all: statements.flatMap(
          (statement) => this.writes.elementsOf({ module, node: statement }).writes,
        ),
      })),
    ];

    for (const { module, node, all } of found) {
      const write = all.find((each) => this.needsHold(each));

      if (write !== undefined && !this.writes.tablesNamed({ module, node }).has(RESTORES)) {
        yield finding(
          { module, node },
          `this ${write.operation} of ${write.table?.variable ?? ""} can land in a library that a Restore is filling; write it through heldBatch or a guard that asks holdsNoRestore`,
        );
      }
    }
  }

  private spreadKeys(module: Module, spread: Node): ReadonlyArray<string> {
    const held = this.writes.source.named(module, spread);

    if (held?.kind !== "parameter") return [];

    const keysIn = (node: Node): ReadonlyArray<string> =>
      node.type === "TSPropertySignature"
        ? [keyName(node.key) ?? ""]
        : childrenOf(node).flatMap((child) => keysIn(child));

    return held.node.params
      .filter((parameter) => parameter.type === "Identifier" && parameter.name === held.name)
      .flatMap((parameter) => keysIn(parameter));
  }

  private countsOn(module: Module, property: Readonly<{ key: Node; value: Node }>): boolean {
    const value = unwrapped(property.value);

    return (
      value.type === "TaggedTemplateExpression" &&
      value.quasi.expressions.some(
        (part) => this.writes.columnOf(module, part)?.column === keyName(property.key),
      )
    );
  }

  private *withoutRevision(): Generator<string> {
    const changes: Array<{
      at: Write;
      table: Table;
      columns: ReadonlyArray<string>;
      raised: boolean;
    }> = [];
    const versioned = new Map<Table, Set<string>>();

    for (const { module, node } of this.writes.source.nodesOf("CallExpression")) {
      const write = node.type === "CallExpression" ? this.writes.writeOf(module, node) : null;
      const changed = write === null ? null : this.writes.changedColumns(write);

      if (write === null || write.table === null || changed === null) continue;

      const spread = changed.node.properties.flatMap((property) =>
        property.type === "SpreadElement" ? this.spreadKeys(changed.module, property.argument) : [],
      );
      const written = changed.node.properties.flatMap((property) =>
        property.type === "Property" && !this.countsOn(changed.module, property) ? [property] : [],
      );
      const columns = [...spread, ...written.map(({ key }) => keyName(key) ?? "")];
      const raised = columns.includes(REVISION) || propertyOf(changed.node, REVISION) !== null;

      changes.push({ at: write, table: write.table, columns, raised });

      if (raised) {
        const together = versioned.get(write.table) ?? new Set<string>();

        for (const column of spread) together.add(column);

        for (const { key, value } of written) {
          if (value.type !== "Literal") together.add(keyName(key) ?? "");
        }

        versioned.set(write.table, together);
      }
    }

    for (const { at, table, columns, raised } of changes) {
      const moved = columns.filter((column) => versioned.get(table)?.has(column) === true);

      if (moved.length > 0 && !raised) {
        yield finding(
          at,
          `this write changes ${moved.join(", ")} of ${table.variable} and leaves its revision, so an answer about the old value still passes the revision check; raise the revision in the same statement`,
        );
      }
    }
  }

  private guardParameters(): ReadonlyMap<Node, ReadonlySet<string>> {
    const conditions = new Map<Node, Set<string>>();
    const calls = this.writes.source.nodesOf("CallExpression");
    let size = -1;
    let total = 0;

    while (total > size) {
      size = total;

      for (const { module, node } of calls) {
        for (const part of this.guardedBy(module, node, conditions)) {
          total += this.markParameters(module, part, conditions);
        }
      }
    }

    return conditions;
  }

  private guardedBy(
    module: Module,
    node: Node,
    conditions: ReadonlyMap<Node, ReadonlySet<string>>,
  ): ReadonlyArray<Node> {
    if (node.type !== "CallExpression") return [];

    const write = memberName(node.callee) === "select" ? this.writes.writeOf(module, node) : null;

    if (write !== null) return write.table?.name === GUARDS ? node.arguments : [];

    const callee = this.writes.source.functionOf(module, node.callee);
    const names = callee === null ? undefined : conditions.get(callee.node);

    return callee === null || names === undefined
      ? []
      : node.arguments.filter((_, index) => {
          const parameter = callee.node.params[index];

          return parameter?.type === "Identifier" && names.has(parameter.name);
        });
  }

  private markParameters(module: Module, node: Node, conditions: Map<Node, Set<string>>): number {
    const held = this.writes.source.named(module, node);
    let added = 0;

    if (held?.kind === "parameter") {
      const names = conditions.get(held.node) ?? new Set<string>();

      if (!names.has(held.name)) added += 1;

      conditions.set(held.node, names.add(held.name));
    }

    for (const child of childrenOf(node)) added += this.markParameters(module, child, conditions);

    return added;
  }

  private *constantGuards(): Generator<string> {
    const conditions = this.guardParameters();
    const problem =
      "this guard always holds, so the write lands whatever changed since its inputs were read; pass the condition it relies on, or leave the guard out";

    for (const { module, node } of this.writes.source.nodesOf("CallExpression")) {
      if (this.guardedBy(module, node, conditions).some((part) => constantCondition(part))) {
        yield finding({ module, node }, problem);
      }

      const write = node.type === "CallExpression" ? this.writes.writeOf(module, node) : null;
      const condition = write === null ? null : conditionOf(write);

      if (condition !== null) {
        for (const part of this.switchedOff(condition.value)) {
          yield finding({ module: condition.module, node: part }, problem);
        }
      }
    }
  }

  private switchedOff(node: Node): ReadonlyArray<Node> {
    if (isFunction(node)) return [];

    return [
      ...(node.type === "ConditionalExpression" && (isOff(node.consequent) || isOff(node.alternate))
        ? [node]
        : []),
      ...childrenOf(node).flatMap((child) => this.switchedOff(child)),
    ];
  }

  private answersRefusal(module: Module, call: Node): boolean {
    if (call.type !== "CallExpression") return false;

    const callee = this.writes.source.functionOf(module, call.callee);
    const write = this.writes.writeOf(module, call);

    if (write !== null) {
      const changed = this.writes.changedColumns(write);

      return (
        this.isConditional(write) && changed !== null && propertyOf(changed.node, STATE) !== null
      );
    }

    const type = callee?.node.returnType;

    return (
      callee !== null &&
      type !== null &&
      type !== undefined &&
      /^:\s*Promise<boolean>/u.test(textOf({ module: callee.module, node: type })) &&
      this.writes.tablesNamed(callee).size > 0
    );
  }

  private answersAfter(owner: FunctionNode, statement: Node, module: Module): boolean {
    const block = this.writes.source.parentOf(statement);
    const following = block?.type === "BlockStatement" ? childrenOf(block) : [];
    const next = following[following.indexOf(statement) + 1];

    if (next?.type === "ThrowStatement") return false;

    const type = owner.returnType;

    if (
      type !== null &&
      type !== undefined &&
      /^:\s*Promise<void>/u.test(textOf({ module, node: type }))
    ) {
      return false;
    }

    return resultsOf(owner).some((result) => result.start > statement.end);
  }

  private *ignoredRefusals(): Generator<string> {
    for (const { module, node } of this.writes.source.nodesOf("ExpressionStatement")) {
      if (node.type !== "ExpressionStatement" || node.expression.type !== "AwaitExpression") {
        continue;
      }

      const call = unwrapped(node.expression.argument);
      const owner = this.writes.source.functionAround(node);

      if (
        owner !== null &&
        this.answersRefusal(module, call) &&
        this.answersAfter(owner, node, module)
      ) {
        yield finding(
          { module, node },
          "this write may match no row, and the function answers as if it had landed; use its result, or wrap it in evenIfOvertaken() when the answer is right either way",
        );
      }
    }
  }
}
