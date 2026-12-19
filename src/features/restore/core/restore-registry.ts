import { getTableName, is } from "drizzle-orm";
import type { SQLiteTable } from "drizzle-orm/sqlite-core";
import { SQLiteBaseInteger, getTableConfig } from "drizzle-orm/sqlite-core";
import { z } from "zod";

import { fileReferenceOf, holdsFileReference } from "../../../core/contract/file-references.ts";
import type { BackupTable, Singleton } from "../../../core/kernel/backup-table-types.ts";
import { BACKUP_TABLES, backupTable } from "../../../core/kernel/backup-tables.ts";
import { rowKeyColumns } from "../../../core/kernel/library-changes.ts";
import type { Rewrite } from "../../../core/kernel/restore-rewrites.ts";
import { isAbsent } from "../../../core/kernel/restore-rules.ts";
import type { RowRule } from "../../../core/kernel/restore-rules.ts";
import { SCHEMA_TABLES } from "../../../core/kernel/schema-tables.ts";
import { cellOf } from "./restore-cells.ts";
import type { Row } from "./restore-lines.ts";

type LeftOutColumnDefault = string | number | null;

interface ColumnSpec {
  readonly name: string;
  readonly cell: z.ZodType;
}

export interface TableSpec {
  readonly name: string;
  readonly table: SQLiteTable;
  readonly columns: ReadonlyArray<ColumnSpec>;
  readonly optional: ReadonlyArray<ColumnSpec>;
  readonly defaults: Readonly<Record<string, LeftOutColumnDefault>>;
  readonly rewrites: Readonly<Record<string, Rewrite>>;
  readonly rule: RowRule | null;
  readonly perItemMax: number | null;
  readonly parents: ReadonlyArray<
    Readonly<{
      table: string;
      columns: ReadonlyArray<string>;
      parentColumns: ReadonlyArray<string>;
    }>
  >;
  readonly autoIncrement: boolean;
  readonly singleton: Singleton | null;
  readonly rebuiltInto: ReadonlyArray<SQLiteTable>;
}

type TablesByName = Readonly<ReadonlyMap<string, SQLiteTable>>;

const Literal = z.union([z.number(), z.string(), z.boolean().transform((flag) => (flag ? 1 : 0))]);

function defaultValueOf(
  column: Readonly<{ notNull: boolean; default: unknown }>,
): LeftOutColumnDefault | undefined {
  const literal = Literal.safeParse(column.default);

  if (literal.success) return literal.data;

  return column.notNull ? undefined : null;
}

function defaultsOf(
  name: string,
  columns: ReadonlyArray<Readonly<{ name: string; notNull: boolean; default: unknown }>>,
  exported: ReadonlyArray<string>,
) {
  return Object.fromEntries(
    columns.flatMap((column) => {
      if (exported.includes(column.name)) return [];

      const defaultValue = defaultValueOf(column);

      if (defaultValue !== undefined) return [[column.name, defaultValue] as const];

      throw new Error(`${name}.${column.name} is left out of a backup and has no default`);
    }),
  );
}

function rebuiltIntoOf(schemaTables: TablesByName, name: string, names: ReadonlyArray<string>) {
  return names.map((target) => {
    const found = schemaTables.get(target);

    if (found === undefined) {
      throw new Error(`${name} is rebuilt into ${target}, which the schema lacks`);
    }

    return found;
  });
}

function declaredCells(
  name: string,
  exported: Readonly<BackupTable>,
): Readonly<Record<string, z.ZodType>> {
  const declared = exported.cells ?? {};
  const listed = new Set([...exported.columns, ...(exported.optional ?? [])]);

  for (const column of Object.keys(declared)) {
    if (!listed.has(column)) {
      throw new Error(`${name} declares a cell for ${column}, which the backup does not list`);
    }
  }

  return declared;
}

function columnSpecs(
  name: string,
  columns: ReadonlyArray<Parameters<typeof cellOf>[0]>,
  exported: Readonly<BackupTable>,
  declared: Readonly<Record<string, z.ZodType>>,
): ReadonlyArray<ColumnSpec> {
  return exported.columns.map((column) => {
    const found = columns.find((held) => held.name === column);

    if (found === undefined) throw new Error(`${name} has no column ${column}`);

    return { name: column, cell: cellOf(found, declared[column]) };
  });
}

function optionalSpecs(
  name: string,
  exported: Readonly<BackupTable>,
  declared: Readonly<Record<string, z.ZodType>>,
): ReadonlyArray<ColumnSpec> {
  return (exported.optional ?? []).map((column) => {
    const cell = declared[column];

    if (cell === undefined) throw new Error(`${name}.${column} has no cell for a restore`);

    return { name: column, cell };
  });
}

function specOf(schemaTables: TablesByName, name: string, table: SQLiteTable): TableSpec {
  const { columns, foreignKeys } = getTableConfig(table);
  const exported = backupTable(name);
  const declared = declaredCells(name, exported);

  if (exported.perItemMax !== undefined && rowKeyColumns(name)[0] !== "item_id") {
    throw new Error(
      `${name} limits its rows for each Item but its key does not start with item_id`,
    );
  }

  return {
    name,
    table,
    columns: columnSpecs(name, columns, exported, declared),
    optional: optionalSpecs(name, exported, declared),
    defaults: defaultsOf(name, columns, exported.columns),
    rewrites: exported.rewrites ?? {},
    rule: exported.rule ?? null,
    perItemMax: exported.perItemMax ?? null,
    parents: foreignKeys.map((key) => {
      const reference = key.reference();

      return {
        table: getTableName(reference.foreignTable),
        columns: reference.columns.map((column) => column.name),
        parentColumns: reference.foreignColumns.map((column) => column.name),
      };
    }),
    autoIncrement: columns.some(
      (column) => column.primary && is(column, SQLiteBaseInteger) && column.autoIncrement,
    ),
    singleton: exported.singleton ?? null,
    rebuiltInto: rebuiltIntoOf(schemaTables, name, exported.rebuiltInto ?? []),
  };
}

function ordered(parents: Readonly<Record<string, ReadonlyArray<string>>>): ReadonlyArray<string> {
  const order: Array<string> = [];

  const visit = (name: string): void => {
    if (order.includes(name)) return;

    for (const parent of parents[name] ?? []) {
      if (Object.hasOwn(parents, parent) && parent !== name) visit(parent);
    }

    order.push(name);
  };

  for (const name of Object.keys(parents)) visit(name);

  return order;
}

function buildRegistry() {
  const held = SCHEMA_TABLES;

  const specs = new Map(
    Object.keys(BACKUP_TABLES).map((name) => {
      const table = held.get(name);

      if (table === undefined) throw new Error(`The schema has no table ${name}`);

      return [name, specOf(held, name, table)] as const;
    }),
  );

  const parents = Object.fromEntries(
    Array.from(specs, ([name, spec]) => [name, spec.parents.map(({ table }) => table)]),
  );

  return { specs, order: ordered(parents) };
}

const REGISTRY = buildRegistry();

export const RESTORE_ORDER: ReadonlyArray<string> = REGISTRY.order;

export const RESTORE_TABLES: ReadonlyArray<string> = Array.from(REGISTRY.specs.keys());

export function tableSpec(name: string): TableSpec | undefined {
  return REGISTRY.specs.get(name);
}

type LineVerdict = "valid" | "unknown-column" | "missing-column" | "format";

function columnsVerdict(spec: Readonly<TableSpec>, row: Readonly<Row>): LineVerdict {
  const held = new Set([...spec.columns, ...spec.optional].map(({ name }) => name));

  if (Object.keys(row).some((column) => !held.has(column))) return "unknown-column";

  return spec.columns.every(({ name }) => Object.hasOwn(row, name)) ? "valid" : "missing-column";
}

function validFileReference(table: string, row: Readonly<Row>): boolean {
  const reference = fileReferenceOf(table);
  if (reference === null) return true;
  const cells = { key: row[reference.key], owner: row[reference.owner] };
  return holdsFileReference(reference, cells);
}

export function lineVerdict(spec: Readonly<TableSpec>, row: Readonly<Row>): LineVerdict {
  const verdict = columnsVerdict(spec, row);

  if (verdict !== "valid") return verdict;

  return spec.columns.every(({ name, cell }) => cell.safeParse(row[name] ?? null).success) &&
    spec.optional.every(
      ({ name, cell }) => isAbsent(row[name]) || cell.safeParse(row[name]).success,
    ) &&
    (spec.rule?.(row) ?? true) &&
    validFileReference(spec.name, row)
    ? "valid"
    : "format";
}
