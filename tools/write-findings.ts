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

const STATE = "state";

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

const TAKES_THE_RESULT = /^(?:map|flatMap|filter|then|catch|finally|batch)$/u;

const EVERY_PROMISE = /^(?:all|allSettled|any|race)$/u;

const MAX_DEPTH = 6;

type Columns = ReadonlyArray<{ readonly table: Table; readonly column: string }>;

function conditionOf(write: Write): (Placed & { readonly value: Node }) | null {
  return step(write, "where");
}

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
        ...this.constantGuards(),
        ...this.ignoredRefusals(),
      ]),
    ].toSorted();
  }

  absent(): ReadonlyArray<string> {
    return [
      ...this.writes.absent(),
      ...(this.backedUp.size === 0 ? [`the tables of ${BACKUP_REGISTRY}`] : []),
      ...(this.writes.knows(RESTORES) ? [] : [`the table ${RESTORES}`]),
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
      return ONLY_EQUALITY.test(node.quasi.quasis.map(({ value }) => value.raw).join(" ")) &&
        !node.quasi.expressions.some((part) => this.selects(module, part))
        ? this.together(
            sqlAround(node)
              .filter(({ before }, index) => index === 0 || !COMPARED_WITH.test(before))
              .map(({ value }) => only(value) ?? this.keyColumns(module, value, depth + 1)),
          )
        : null;
    }

    if (node.type !== "CallExpression") return null;

    const name = calleeName(node) ?? "";

    if (name === "and" || name === "or") {
      const parts = node.arguments.map((part) => this.keyColumns(module, part, depth + 1));
      const enough = name === "or" ? parts.find((part) => part !== null && keepsToKey(part)) : null;

      return enough ?? this.together(parts);
    }

    if (NAMES_ONE_COLUMN.has(name)) {
      return node.arguments.some((part) => this.selects(module, part))
        ? null
        : (only(node.arguments[0]) ?? only(node.arguments[1]));
    }

    const callee = this.writes.source.functionOf(module, node.callee);
    const [result, ...others] = callee === null ? [] : resultsOf(callee.node);

    return callee === null || result === undefined || others.length > 0
      ? null
      : this.keyColumns(callee.module, result, depth + 1);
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

  private together(parts: ReadonlyArray<Columns | null>): Columns | null {
    return parts.some((part) => part === null) ? null : parts.flatMap((part) => part ?? []);
  }

  private namesOnlyKey({ module, value }: { module: Module; value: Node }): boolean {
    const columns = this.keyColumns(module, value);

    return columns !== null && keepsToKey(columns);
  }

  private isConditional(write: Write): boolean {
    if (write.operation !== "insert") {
      const condition = conditionOf(write);

      return condition !== null && !this.namesOnlyKey(condition);
    }

    const replaced = step(write, "onConflictDoUpdate");
    const asked = replaced === null ? null : propertyOf(replaced.value, "setWhere");

    return (
      has(write, "select") ||
      has(write, "onConflictDoNothing") ||
      (replaced !== null &&
        asked !== null &&
        !this.namesOnlyKey({ module: replaced.module, value: asked }))
    );
  }

  private *alone(): Generator<Placed & { readonly write: Write }> {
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

      for (const statement of this.startedBy(module, [...awaited, ...returned])) {
        const write = this.writes.writeOf(statement.module, statement.node);

        if (write !== null) yield { module: statement.module, node: statement.node, write };
      }
    }
  }

  private startedBy(module: Module, nodes: ReadonlyArray<Node>): ReadonlyArray<Placed> {
    const started: Array<Placed> = [];

    for (const node of nodes.flatMap((each) => this.branches(each))) {
      started.push({ module, node }, ...this.startedTogether(module, node));
    }

    return started;
  }

  private isHandedOver(node: FunctionNode): boolean {
    const call = this.writes.source.parentOf(node);

    return (
      call?.type === "CallExpression" &&
      call.callee !== node &&
      !TAKES_THE_RESULT.test(calleeName(call) ?? "")
    );
  }

  private startedTogether(module: Module, node: Node): ReadonlyArray<Placed> {
    if (node.type !== "CallExpression" || !EVERY_PROMISE.test(memberName(node.callee) ?? "")) {
      return [];
    }

    const [first] = node.arguments;
    const list = first === undefined ? null : this.listAt(module, first);

    if (list?.node.type === "ArrayExpression") {
      return list.node.elements.flatMap((element) =>
        element === null
          ? []
          : this.branches(element).map((each) => ({ module: list.module, node: each })),
      );
    }

    if (list?.node.type !== "CallExpression" || memberName(list.node.callee) !== "map") return [];

    const [made] = list.node.arguments;
    const maker =
      made === undefined || isFunction(made)
        ? { ...list, node: made }
        : this.writes.source.functionOf(list.module, made);

    return isFunction(maker?.node)
      ? resultsOf(maker.node).map((result) => ({ module: maker.module, node: result }))
      : [];
  }

  private listAt(module: Module, wrapped: Node): Placed {
    const node = unwrapped(wrapped);

    return this.writes.source.valueOf(module, node) ?? { module, node };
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
      if (!write.excused && !this.isConditional(write)) {
        yield finding({ module, node }, overtakable(write));
      }
    }

    for (const { module, node, guarded, statements } of this.batches()) {
      const asked = guarded && !this.writes.asksOnly(RESTORES, module, node, statements);

      if (asked) continue;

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

      if (write !== undefined && !this.writes.asksFor(RESTORES, { module, node })) {
        yield finding(
          { module, node },
          `this ${write.operation} of ${write.table?.variable ?? ""} can land in a library that a Restore is filling; write it through heldBatch or a guard that asks holdsNoRestore`,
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

    for (const { module, node } of this.writes.source.nodesOf("Property")) {
      const value = node.type === "Property" ? node.value : null;
      const [result, ...others] = isFunction(value) ? resultsOf(value) : [];

      if (result !== undefined && others.length === 0 && this.isConstant(module, result)) {
        yield finding({ module, node }, problem);
      }
    }

    for (const { module, node } of this.writes.source.nodesOf("CallExpression")) {
      if (
        this.guardedBy(module, node, conditions).some(
          (part) => this.isConstant(module, part) || this.switchedOff(module, part).length > 0,
        )
      ) {
        yield finding({ module, node }, problem);
      }

      const write = node.type === "CallExpression" ? this.writes.writeOf(module, node) : null;
      const condition = write === null ? null : conditionOf(write);

      if (condition !== null) {
        for (const part of this.switchedOff(condition.module, condition.value)) {
          yield finding({ module: condition.module, node: part }, problem);
        }
      }
    }
  }

  private isConstant(module: Module, node: Node): boolean {
    const value = this.writes.source.valueOf(module, node);

    return constantCondition(node) || (value !== null && constantCondition(value.node));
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

    if (node.type === "CallExpression" && calleeName(node) === "or") {
      return node.arguments.flatMap((part) =>
        part.type === "ConditionalExpression" ? [] : this.switchedOff(module, part, asks),
      );
    }

    const joins =
      node.type === "TaggedTemplateExpression" ||
      node.type === "TemplateLiteral" ||
      node.type === "LogicalExpression" ||
      (node.type === "CallExpression" && calleeName(node) === "and");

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

    if (write !== null) {
      const changed = this.writes.changedColumns(write);

      return (
        !write.excused &&
        this.isConditional(write) &&
        (changed !== null || write.operation === "delete")
      );
    }

    const type = callee?.node.returnType;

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

  private isUsed(node: Node, declared: Node & { readonly name: string }): boolean {
    if (node.type === "Identifier") return node !== declared && node.name === declared.name;

    if (node.type === "UnaryExpression" && node.operator === "void") {
      return node.argument.type !== "Identifier" && this.isUsed(node.argument, declared);
    }

    return childrenOf(node).some((child) => this.isUsed(child, declared));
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
