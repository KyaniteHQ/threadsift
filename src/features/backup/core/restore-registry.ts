import { getTableName, is } from "drizzle-orm";
import type { SQLiteTable } from "drizzle-orm/sqlite-core";
import { SQLiteBaseInteger, getTableConfig } from "drizzle-orm/sqlite-core";
import { z } from "zod";

import { fileReferenceOf, holdsFileReference } from "../../../core/contract/file-references.ts";
import type { BackupTable, Singleton } from "./backup-table-types.ts";
import { BACKUP_TABLES, backupTable } from "./backup-tables.ts";
import { rowKeyColumns } from "./library-changes.ts";
import { cellOf, ruleOf } from "./restore-cells.ts";
import type { CellRule } from "./restore-cells.ts";
import type { Row } from "./restore-lines.ts";
import type { Rewrite } from "./restore-rewrites.ts";
import { isAbsent } from "./restore-rules.ts";
import type { RowRule } from "./restore-rules.ts";
import { SCHEMA_TABLES } from "./schema-tables.ts";

type LeftOutColumnDefault = string | number | null;

interface ColumnSpec {
  readonly name: string;
  readonly holds: CellRule;
}

export interface TableSpec {
  readonly name: string;
  readonly table: SQLiteTable;
  readonly columns: ReadonlyArray<ColumnSpec>;
  readonly optional: ReadonlyArray<ColumnSpec>;
  readonly names: ReadonlySet<string>;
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

const Literal = z.union([z.number(), z.string(), z.boolean().transform((flag) => (flag ? 1 : 0))]);

interface ColumnDefault {
  readonly notNull: boolean;
  readonly default: unknown;
}

function defaultValueOf(column: Readonly<ColumnDefault>): LeftOutColumnDefault | undefined {
  const literal = Literal.safeParse(column.default);

  if (literal.success) return literal.data;

  return column.notNull ? undefined : null;
}

function defaultsOf(
  name: string,
  columns: ReadonlyArray<Readonly<ColumnDefault & { name: string }>>,
  exported: ReadonlyArray<string>,
) {
  const kept = new Set(exported);

  return Object.fromEntries(
    columns.flatMap((column) => {
      if (kept.has(column.name)) return [];

      const defaultValue = defaultValueOf(column);

      if (defaultValue !== undefined) return [[column.name, defaultValue] as const];

      throw new Error(`${name}.${column.name} is left out of a backup and has no default`);
    }),
  );
}

function rebuiltIntoOf(name: string, names: ReadonlyArray<string>) {
  return names.map((target) => {
    const found = SCHEMA_TABLES.get(target);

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
  const held = new Map(columns.map((column) => [column.name, column]));

  return exported.columns.map((column) => {
    const found = held.get(column);

    if (found === undefined) throw new Error(`${name} has no column ${column}`);

    return { name: column, holds: cellOf(found, declared[column]) };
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

    return { name: column, holds: ruleOf(cell) };
  });
}

function specOf(name: string, table: SQLiteTable): TableSpec {
  const { columns, foreignKeys } = getTableConfig(table);
  const exported = backupTable(name);
  const declared = declaredCells(name, exported);

  if (exported.perItemMax !== undefined && rowKeyColumns(name)[0] !== "item_id") {
    throw new Error(
      `${name} limits its rows for each Item but its key does not start with item_id`,
    );
  }

  const required = columnSpecs(name, columns, exported, declared);
  const optional = optionalSpecs(name, exported, declared);

  return {
    name,
    table,
    columns: required,
    optional,
    names: new Set([...required, ...optional].map((column) => column.name)),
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
    rebuiltInto: rebuiltIntoOf(name, exported.rebuiltInto ?? []),
  };
}

function ordered(parents: Readonly<Record<string, ReadonlyArray<string>>>): ReadonlyArray<string> {
  const order: Array<string> = [];

  const visit = (name: string): void => {
    if (order.includes(name)) return;

    for (const parent of parents[name] ?? []) {
      // oxlint-disable-next-line threadsift/outside-text -- The tables and their references are those of our own schema.
      if (Object.hasOwn(parents, parent) && parent !== name) visit(parent);
    }

    order.push(name);
  };

  for (const name of Object.keys(parents)) visit(name);

  return order;
}

function buildRegistry() {
  const specs = new Map(
    Object.keys(BACKUP_TABLES).map((name) => {
      const table = SCHEMA_TABLES.get(name);

      if (table === undefined) throw new Error(`The schema has no table ${name}`);

      return [name, specOf(name, table)] as const;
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
  if (Object.keys(row).some((column) => !spec.names.has(column))) return "unknown-column";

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

  return spec.columns.every(({ name, holds }) => holds(row[name] ?? null)) &&
    spec.optional.every(({ name, holds }) => isAbsent(row[name]) || holds(row[name])) &&
    (spec.rule?.(row) ?? true) &&
    validFileReference(spec.name, row)
    ? "valid"
    : "format";
}
