import { unwrapped } from "./source-model.ts";
import { finding } from "./source-writes.ts";
import type { Changed, Column, SourceWrites, Table } from "./source-writes.ts";

const REVISION = "revision";

export class RevisionFindings {
  private readonly writes: SourceWrites;

  constructor(writes: SourceWrites) {
    this.writes = writes;
  }

  absent(): ReadonlyArray<string> {
    return this.writes.declared().some(({ columns }) => columns.has(REVISION))
      ? []
      : [`a table with a column ${REVISION}`];
  }

  all(): ReadonlyArray<string> {
    const found = new Set<string>();

    for (const { module, node } of this.writes.source.nodesOf("CallExpression")) {
      const write = this.writes.writeOf(module, node);
      const table = write?.table ?? null;

      if (write === null || table === null || !table.columns.has(REVISION)) continue;

      const changed = this.writes.changedColumns(write);
      const moved = changed === null ? [] : this.leftBehind(changed, table);

      if (changed !== null && moved.length === 0 && this.keepsNumber(changed)) {
        found.add(
          finding(
            write,
            `this write sets the revision of ${table.variable} without raising it, so an answer about the old value still passes the revision check; add one to the stored number`,
          ),
        );
      }

      if (moved.length > 0) {
        found.add(
          finding(
            write,
            `this write changes ${moved.join(", ")} of ${table.variable} and leaves its revision, so an answer about the old value still passes the revision check; raise the revision in the same statement, or wrap a value that the revision does not cover in evenIfOvertaken()`,
          ),
        );
      }
    }

    return [...found].toSorted();
  }

  private leftBehind({ columns, whole }: Readonly<Changed>, table: Table): ReadonlyArray<string> {
    const revisions = columns.filter(({ name }) => name === REVISION);

    if (revisions.length > 0 && revisions.every((column) => this.writes.isRaised(column))) {
      return [];
    }

    const moved = columns.filter(
      (column) =>
        column.name !== REVISION &&
        !table.keys.some((key) => key.includes(column.name)) &&
        !this.isUncovered(column),
    );

    return [
      ...new Set([
        ...moved.map(({ name }) => name),
        ...(whole ? [] : ["columns that are not written out here"]),
      ]),
    ];
  }

  private keepsNumber({ columns }: Readonly<Changed>): boolean {
    return columns.some(
      (column) =>
        column.name === REVISION &&
        column.value !== null &&
        !this.writes.isRaised(column) &&
        this.writes.source.sourcesOf(column.value).some(({ node }) => node.type !== "Literal"),
    );
  }

  private isUncovered({ name, value }: Column): boolean {
    if (value === null) return false;

    const node = unwrapped(value.node);

    if (node.type === "CallExpression") return this.writes.isMarked(value.module, node);

    return (
      node.type === "TaggedTemplateExpression" &&
      node.quasi.expressions.some(
        (part) => this.writes.columnOf(value.module, part)?.column === name,
      )
    );
  }
}
