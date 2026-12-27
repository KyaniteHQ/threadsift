import { childrenOf, keyName, propertyOf, unwrapped } from "./source-model.ts";
import type { Module, Node } from "./source-model.ts";
import { finding } from "./source-writes.ts";
import type { SourceWrites, Table, Write } from "./source-writes.ts";

const REVISION = "revision";

interface Change {
  readonly at: Write;
  readonly table: Table;
  readonly columns: ReadonlyArray<string>;
  readonly raised: boolean;
}

export class RevisionFindings {
  private readonly writes: SourceWrites;
  private readonly changes: Array<Change> = [];
  private readonly versioned = new Map<Table, Set<string>>();

  constructor(writes: SourceWrites) {
    this.writes = writes;
    this.gatherChanges();
  }

  absent(): ReadonlyArray<string> {
    return this.versioned.size === 0 ? [`a write that raises a column ${REVISION}`] : [];
  }

  all(): ReadonlyArray<string> {
    const found = new Set<string>();

    for (const { at, table, columns, raised } of this.changes) {
      const moved = columns.filter((column) => this.versioned.get(table)?.has(column) === true);

      if (moved.length > 0 && !raised) {
        found.add(
          finding(
            at,
            `this write changes ${moved.join(", ")} of ${table.variable} and leaves its revision, so an answer about the old value still passes the revision check; raise the revision in the same statement`,
          ),
        );
      }
    }

    return [...found].toSorted();
  }

  private gatherChanges(): void {
    for (const { module, node } of this.writes.source.nodesOf("CallExpression")) {
      const write = this.writes.writeOf(module, node);
      const changed = write === null ? null : this.writes.changedColumns(write);

      if (write === null || write.table === null || changed === null) continue;

      const { table } = write;
      const spread = changed.node.properties.flatMap((property) =>
        property.type === "SpreadElement" ? this.spreadKeys(changed.module, property.argument) : [],
      );
      const written = changed.node.properties.flatMap((property) =>
        property.type === "Property" && !this.countsOn(changed.module, property) ? [property] : [],
      );
      const raise = propertyOf(changed.node, REVISION);
      const raised =
        raise === null
          ? spread.includes(REVISION)
          : this.writes.columnOf(changed.module, raise) === null;

      this.changes.push({
        at: write,
        table,
        columns: [...spread, ...written.map(({ key }) => keyName(key) ?? "")],
        raised,
      });

      if (!raised) continue;

      const together = this.versioned.get(table) ?? new Set<string>();
      const onlyOne = changed.node.properties.length === 2;

      for (const column of spread) together.add(column);

      for (const { key, value } of written) {
        if (value.type !== "Literal" || onlyOne) together.add(keyName(key) ?? "");
      }

      this.versioned.set(table, together);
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
}
