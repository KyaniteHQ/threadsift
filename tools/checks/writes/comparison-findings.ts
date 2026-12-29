import type { ESTree } from "vite";

import {
  isFunction,
  keyName,
  memberName,
  namesBound,
  resultsOf,
  unwrapped,
  textOf,
} from "./source-model.ts";
import type { Module, Node, Placed } from "./source-model.ts";
import { finding, sqlAround, step } from "./source-writes.ts";
import type { SourceWrites, Table } from "./source-writes.ts";

const COMPARED_BEFORE = /(?:=|<>|\b(?:is|is not|like|glob))\s*$/iu;

const COMPARED_AFTER = /^\s*(?:=|<>|(?:not )?(?:like|glob)\b|is (?:not )?(?!null\b|not\b))/iu;

const COMPARISONS: ReadonlySet<string> = new Set(["eq", "ne", "like", "notLike", "glob"]);

const FENCED = /^\s*(?:=|is)\s*$/iu;

const WRITTEN_OUT = /^\s*(?:=|is)\s*(?:\d|')/iu;

const NUMBER = /^\s*\d+\s*$/u;

const MOMENT = /At$/u;

const GENERATION = "generation";

const READS = /^(?:from|\w*[jJ]oin)$/u;

const DISTINCT = /\b(?:selectDistinct|countDistinct)\(|\bdistinct\b/iu;

const TOTALS = /\b(?:count|sum|avg|total|group_concat|json_group_array)\(/iu;

const BEFORE_TABLE = /\b(?:from|join)\s*$/iu;

const GROUPED = /\.groupBy\(/u;

const SAME: ReadonlySet<string> = new Set(["===", "!==", "==", "!="]);

interface Equality {
  readonly module: Module;
  readonly table: Table;
  readonly column: string;
  readonly value: Node | null;
}

function nameOf({ table, column }: Readonly<{ table: Table; column: string }>): string {
  return `${table.name}.${column}`;
}

function repeated(table: Table): string {
  return `${table.variable} can hold one row in several generations, so this reads and counts it more than once; name the generation in the where, or use selectDistinct`;
}

export class ComparisonFindings {
  private readonly writes: SourceWrites;

  constructor(writes: SourceWrites) {
    this.writes = writes;
  }

  all(): ReadonlyArray<string> {
    return [
      ...new Set([
        ...this.comparedJson(),
        ...this.returningValues(),
        ...this.loweredFences(),
        ...this.repeatedKeys(),
        ...this.repeatedGenerations(),
      ]),
    ].toSorted();
  }

  private equalitiesOf({ module, node: wrapped }: Placed): ReadonlyArray<Equality | null> {
    const node = unwrapped(wrapped);
    const equality = (compared: Node | undefined, value: Node | undefined): Equality | null => {
      const column = compared === undefined ? null : this.writes.columnOf(module, compared);

      return column === null || value === undefined ? null : { module, ...column, value };
    };

    if (node.type === "LogicalExpression") return this.equalitiesOf({ module, node: node.left });

    const held = this.writes.source.valueOf(module, node);

    if (held !== null) return this.equalitiesOf(held);

    if (node.type === "TaggedTemplateExpression") return this.equalitiesIn(module, node);

    if (node.type !== "CallExpression") return [null];

    if (this.writes.operatorOf(module, node) === "and") {
      return node.arguments.flatMap((part) => this.equalitiesOf({ module, node: part }));
    }

    return [
      this.writes.operatorOf(module, node) === "eq"
        ? equality(node.arguments[0], node.arguments[1])
        : null,
    ];
  }

  private equalitiesIn(
    module: Module,
    node: ESTree.TaggedTemplateExpression,
  ): ReadonlyArray<Equality | null> {
    const parts = sqlAround(node);
    const found: Array<Equality | null> = [];

    for (let index = 0; index < parts.length; index += 1) {
      const part = parts[index];
      const column = part === undefined ? null : this.writes.columnOf(module, part.value);
      const written = part !== undefined && WRITTEN_OUT.test(part.after);
      const compared = part !== undefined && FENCED.test(part.after);
      const value = compared ? parts[index + 1]?.value : null;

      if (column === null || value === undefined || (!written && !compared)) {
        found.push(null);
      } else {
        found.push({ module, ...column, value });
      }

      if (compared) index += 1;
    }

    return found;
  }

  private risingNames(): ReadonlySet<string> {
    const names = new Set<string>();

    for (const { module, node } of this.writes.source.nodesOf("CallExpression")) {
      const write = this.writes.writeOf(module, node);
      const changed = write === null ? null : this.writes.changedColumns(write);

      for (const column of changed?.columns ?? []) {
        if (this.writes.isRaised(column)) names.add(column.name);
      }
    }

    return names;
  }

  private *returningValues(): Generator<string> {
    const rising = this.risingNames();

    for (const { module, node } of this.writes.source.nodesOf("CallExpression")) {
      const write = this.writes.writeOf(module, node);
      const condition = write === null ? null : step(write, "where");
      const changed = write === null ? null : this.writes.changedColumns(write);

      if (write === null || condition === null || changed === null) continue;

      const { keys } = write.table ?? { keys: [] };
      const compared = this.equalitiesOf({
        module: condition.module,
        node: condition.value,
      }).filter((each) => each === null || !keys.some((key) => key.includes(each.column)));
      const [only, ...others] = compared;

      if (
        only !== undefined &&
        only !== null &&
        others.length === 0 &&
        only.value !== null &&
        unwrapped(only.value).type !== "Literal" &&
        !MOMENT.test(only.column) &&
        !rising.has(only.column) &&
        changed.columns.some(
          (column) => column.name === only.column && !this.writes.isRaised(column),
        )
      ) {
        yield finding(
          { module: condition.module, node: condition.node },
          `this update trusts that ${only.column} still holds the value that was read, and the column can leave that value and come back to it; compare the claim, the revision or the time of the last write too`,
        );
      }
    }
  }

  fences(): ReadonlySet<string> {
    const names = new Set<string>();

    const add = (module: Module, compared: Node | undefined, value: Node | undefined): void => {
      const column = compared === undefined ? null : this.writes.columnOf(module, compared);

      if (column !== null && value !== undefined && this.isTaken(module, value, column.column)) {
        names.add(nameOf(column));
      }
    };

    for (const { module, node } of this.writes.source.nodesOf("TaggedTemplateExpression")) {
      if (node.type !== "TaggedTemplateExpression") continue;

      const parts = sqlAround(node);

      for (const [index, { value, after }] of parts.entries()) {
        if (FENCED.test(after)) add(module, value, parts[index + 1]?.value);
      }
    }

    for (const { module, node } of this.writes.source.nodesOf("CallExpression")) {
      if (node.type === "CallExpression" && this.writes.operatorOf(module, node) === "eq") {
        add(module, node.arguments[0], node.arguments[1]);
      }
    }

    return names;
  }

  private isTaken(module: Module, wrapped: Node, column: string): boolean {
    const value = unwrapped(wrapped);

    if (memberName(value) === column) return true;

    const held = this.writes.source.named(module, value);

    if (held?.node.type !== "VariableDeclarator") {
      return held?.kind === "parameter" && value.type === "Identifier" && value.name === column;
    }

    if (held.node.id.type !== "ObjectPattern") {
      return (
        held.node.init !== null && this.isTaken(held.module, unwrapped(held.node.init), column)
      );
    }

    return held.node.id.properties.some(
      (property) =>
        property.type === "Property" &&
        keyName(property.key) === column &&
        namesBound(property.value).includes(held.name),
    );
  }

  private *loweredFences(): Generator<string> {
    const fences = this.fences();

    for (const { module, node } of this.writes.source.nodesOf("CallExpression")) {
      const write = this.writes.writeOf(module, node);
      const changed = write === null ? null : this.writes.changedColumns(write);

      if (write?.operation !== "update" || write.table === null || changed === null) continue;

      for (const { name: column, at, value } of changed.columns) {
        if (
          value !== null &&
          this.isNumber(value.module, value.node) &&
          fences.has(nameOf({ table: write.table, column }))
        ) {
          yield finding(
            at,
            `this sets ${column} of ${write.table.variable} back to a number that an older holder may still carry, so its late write passes the comparison; close the row and open a new one, or let the counter only rise`,
          );
        }
      }
    }
  }

  private isNumber(module: Module, wrapped: Node): boolean {
    const value = this.writes.source.valueOf(module, wrapped)?.node ?? unwrapped(wrapped);

    return value.type === "Literal"
      ? typeof value.value === "number"
      : value.type === "TaggedTemplateExpression" &&
          value.quasi.expressions.length === 0 &&
          NUMBER.test(value.quasi.quasis[0]?.value.raw ?? "");
  }

  private columnsNamed(module: Module, node: Node): Set<string> {
    const names = new Set<string>();

    for (const equality of this.equalitiesOf({ module, node })) {
      if (equality !== null) names.add(equality.column);
    }

    return names;
  }

  private *repeatedKeys(): Generator<string> {
    for (const { module, node } of this.writes.source.nodesOf("CallExpression")) {
      if (node.type !== "CallExpression" || memberName(node.callee) !== "select") continue;

      const from = this.nextStep(node, "from");
      const table = from === null ? null : this.writes.tableOf(module, from.arguments[0]);
      const [given] = node.arguments;
      const shape =
        given === undefined
          ? null
          : (this.writes.source.valueOf(module, given)?.node ?? unwrapped(given));
      const [only, ...others] = shape?.type === "ObjectExpression" ? shape.properties : [];

      if (from === null || table === null || only?.type !== "Property" || others.length > 0) {
        continue;
      }

      if (GROUPED.test(textOf({ module, node: this.wholeQuery(from) }))) continue;

      const selected = this.writes.columnOf(module, only.value);
      const keys = table.keys.filter((key) => key.includes(selected?.column ?? ""));
      const where = this.nextStep(from, "where")?.arguments[0];

      if (selected === null || selected.table !== table || keys.length === 0) {
        continue;
      }

      const named = (
        where === undefined ? new Set<string>() : this.columnsNamed(module, where)
      ).add(selected.column);

      if (keys.every((key) => key.some((column) => !named.has(column)))) {
        yield finding(
          { module, node: from },
          `${table.variable} can hold several rows with one ${selected.column}, so this list repeats it and a count of it is too high; use selectDistinct, or name the rest of the key in the where`,
        );
      }
    }
  }

  private *repeatedGenerations(): Generator<string> {
    for (const { module, node } of this.writes.source.nodesOf("CallExpression")) {
      if (node.type !== "CallExpression" || !READS.test(memberName(node.callee) ?? "")) continue;

      const table = this.writes.tableOf(module, node.arguments[0]);

      if (table === null || !table.keys.some((key) => key.length > 1 && key.includes(GENERATION))) {
        continue;
      }

      const query = { module, node: this.wholeQuery(node) };
      const named = this.writes.tablesNamed(query);

      if (!named.has(`${table.name}.${GENERATION}`) && !this.isReadOnce(textOf(query))) {
        yield finding({ module, node }, repeated(table));
      }
    }

    for (const { module, node } of this.writes.source.nodesOf("TaggedTemplateExpression")) {
      if (node.type !== "TaggedTemplateExpression") continue;

      const text = node.quasi.quasis.map((part) => part.value.raw).join(" ");

      if (!TOTALS.test(text) || DISTINCT.test(text)) continue;

      const named = this.writes.tablesNamed({ module, node });

      for (const { value, before } of sqlAround(node)) {
        const table = BEFORE_TABLE.test(before) ? this.writes.tableOf(module, value) : null;

        if (
          table !== null &&
          table.keys.some((key) => key.length > 1 && key.includes(GENERATION)) &&
          !named.has(`${table.name}.${GENERATION}`) &&
          !text.includes(`.${GENERATION}`)
        ) {
          yield finding({ module, node }, repeated(table));
        }
      }
    }
  }

  private isReadOnce(query: string): boolean {
    return DISTINCT.test(query) || (GROUPED.test(query) && !TOTALS.test(query));
  }

  private wholeQuery(call: Node): Node {
    const member = this.writes.source.parentOf(call);
    const next = member === null ? null : this.writes.source.parentOf(member);

    return member?.type === "MemberExpression" && next?.type === "CallExpression"
      ? this.wholeQuery(next)
      : call;
  }

  private nextStep(call: Node, name: string): ESTree.CallExpression | null {
    const member = this.writes.source.parentOf(call);
    const next = member === null ? null : this.writes.source.parentOf(member);

    return member !== null && memberName(member) === name && next?.type === "CallExpression"
      ? next
      : null;
  }

  private jsonColumns(): ReadonlySet<string> {
    const names = new Set<string>();

    for (const { module, node } of this.writes.source.nodesOf("TaggedTemplateExpression")) {
      if (node.type !== "TaggedTemplateExpression") continue;

      for (const { value, before } of sqlAround(node)) {
        const column = /json_(?:extract|each)\(\s*$/u.test(before)
          ? this.writes.columnOf(module, value)
          : null;

        if (column !== null) names.add(nameOf(column));
      }
    }

    return names;
  }

  private isShaped(node: Node | undefined): boolean {
    if (node === undefined) return false;

    if (node.type === "ArrayExpression" || node.type === "ObjectExpression") return true;

    if (node.type !== "CallExpression" || memberName(node.callee) !== "map") return false;

    const [each] = node.arguments;

    return (
      isFunction(each) &&
      resultsOf(each).every((result) => {
        const { type } = unwrapped(result);

        return (
          type === "ObjectExpression" ||
          type === "ArrayExpression" ||
          type === "MemberExpression" ||
          type === "Identifier"
        );
      })
    );
  }

  private isLooseJson(module: Module, wrapped: Node): boolean {
    const node = unwrapped(wrapped);
    const held = this.writes.source.valueOf(module, node);

    if (held !== null) return this.isLooseJson(held.module, held.node);

    return (
      node.type === "CallExpression" &&
      memberName(node.callee) === "stringify" &&
      !this.isShaped(node.arguments[0])
    );
  }

  private isWrittenAsJson(module: Module, wrapped: Node): boolean {
    const node = unwrapped(wrapped);
    const held = this.writes.source.valueOf(module, node);

    if (held !== null) return this.isWrittenAsJson(held.module, held.node);

    return node.type === "CallExpression" && memberName(node.callee) === "stringify";
  }

  private *comparedJson(): Generator<string> {
    const json = this.jsonColumns();
    const problem =
      "this compares JSON as text, and equal values can differ in the order of their keys; compare the fields with json_extract, build the text here with every key written out in order, or pass a list of plain values through listText";
    const isJson = (module: Module, node: Node | undefined): boolean => {
      const column = node === undefined ? null : this.writes.columnOf(module, node);

      return column !== null && json.has(`${column.table.name}.${column.column}`);
    };

    for (const { module, node } of [
      ...this.writes.source.nodesOf("TaggedTemplateExpression"),
      ...this.writes.source.nodesOf("CallExpression"),
    ]) {
      const compared =
        node.type === "TaggedTemplateExpression"
          ? sqlAround(node).some(
              ({ value, before, after }) =>
                (COMPARED_BEFORE.test(before) && this.isLooseJson(module, value)) ||
                (COMPARED_AFTER.test(after) && isJson(module, value)),
            )
          : node.type === "CallExpression" &&
            COMPARISONS.has(this.writes.operatorOf(module, node) ?? "") &&
            (isJson(module, node.arguments[0]) ||
              node.arguments.some((part) => this.isWrittenAsJson(module, part)));

      if (compared) yield finding({ module, node }, problem);
    }

    for (const { module, node } of this.writes.source.nodesOf("BinaryExpression")) {
      if (
        node.type === "BinaryExpression" &&
        SAME.has(node.operator) &&
        [node.left, node.right].some((side) => this.isWrittenAsJson(module, side))
      ) {
        yield finding({ module, node }, problem);
      }
    }
  }
}
