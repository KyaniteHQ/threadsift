import { is, notExists, sql } from "drizzle-orm";
import { SQLiteColumn, getTableConfig } from "drizzle-orm/sqlite-core";
import type { SQLiteTable } from "drizzle-orm/sqlite-core";

import { fileReferenceOf } from "../../../core/contract/file-references.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { JOB_DONE } from "../../../core/schema/job-tables.ts";
import { exportRuns, libraryChanges } from "../../../core/schema/schema.ts";
import { BACKUP_TABLES, backupTable } from "./backup-tables.ts";
import { SCHEMA_TABLES } from "./schema-tables.ts";

export const FILE_CHANGES = "files";

const ITEMS = "items";

const ITEM_COLUMN = "item_id";

const ITEM_RECORD_TABLES = ["pending_pages", "jobs"];

const LOGGING: ReadonlySet<string> = new Set([
  ...Object.keys(BACKUP_TABLES),
  ...ITEM_RECORD_TABLES,
]);

export function changeLoggingTable(name: string): SQLiteTable {
  const table = LOGGING.has(name) ? SCHEMA_TABLES.get(name) : undefined;

  if (table === undefined) throw new Error(`${name} logs no library change`);

  return table;
}

function keyColumnsOf(name: string): ReadonlyArray<string> {
  const { columns, primaryKeys, indexes } = getTableConfig(changeLoggingTable(name));
  const own = columns.filter((column) => column.primary).map((column) => column.name);

  if (own.length > 0) return own;

  const [composite] = primaryKeys;

  if (composite !== undefined) return composite.columns.map((column) => column.name);

  const unique = indexes.find(({ config }) => config.unique && config.where === undefined);
  const named = unique?.config.columns.flatMap((column) =>
    is(column, SQLiteColumn) ? [column.name] : [],
  );

  if (named === undefined || named.length === 0) {
    throw new Error(`${name} has no key that names one row`);
  }

  return named;
}

const KEY_COLUMNS: ReadonlyMap<string, ReadonlyArray<string>> = new Map(
  Object.keys(BACKUP_TABLES).map((name) => [name, keyColumnsOf(name)]),
);

export function rowKeyColumns(table: string): ReadonlyArray<string> {
  const columns = KEY_COLUMNS.get(table);

  if (columns === undefined) throw new Error(`${table} is not in the backup list`);

  return columns;
}

function namesItemFirst(table: string): boolean {
  return table === ITEMS || rowKeyColumns(table)[0] === ITEM_COLUMN;
}

export const ITEM_KEYED_TABLES: ReadonlyArray<string> = Object.entries(BACKUP_TABLES).flatMap(
  ([table, { scope }]) => (scope === "per-item" && namesItemFirst(table) ? [table] : []),
);

export interface Logged {
  readonly subject: string;
  readonly columns: ReadonlyArray<string>;
  readonly addedOnly: boolean;
  readonly sharing?: string;
}

export interface ChangeSource {
  readonly table: string;
  readonly logs: ReadonlyArray<Logged>;
  readonly updates?: Readonly<{ of: string; when: string }>;
}

const ITEM_TOUCH: Logged = { subject: ITEMS, columns: [ITEM_COLUMN], addedOnly: false };

function carriedBy(parent: string): ReadonlyArray<Logged> {
  return Object.entries(BACKUP_TABLES).flatMap(([table, { scope }]) =>
    scope !== "per-item" && scope !== "whole-table" && scope.carriedBy === parent
      ? [{ subject: table, columns: [scope.column], addedOnly: false }]
      : [],
  );
}

function exportedSource(table: string): ChangeSource {
  const file = fileReferenceOf(table);
  const row: Logged = { subject: table, columns: rowKeyColumns(table), addedOnly: false };

  return {
    table,
    logs: [
      row,
      ...(backupTable(table).orderedPerItem === true ? [{ ...row, sharing: ITEM_COLUMN }] : []),
      ...(backupTable(table).scope === "per-item" && !namesItemFirst(table) ? [ITEM_TOUCH] : []),
      ...carriedBy(table),
      ...(file === null ? [] : [{ subject: FILE_CHANGES, columns: [file.key], addedOnly: true }]),
    ],
  };
}

const ITEM_RECORD_SOURCES: ReadonlyArray<ChangeSource> = [
  { table: "pending_pages", logs: [ITEM_TOUCH] },
  {
    table: "jobs",
    logs: [ITEM_TOUCH],
    updates: {
      of: "state",
      when: `(OLD.\`state\` = '${JOB_DONE}') IS NOT (NEW.\`state\` = '${JOB_DONE}')`,
    },
  },
];

export const CHANGE_SOURCES: ReadonlyArray<ChangeSource> = [
  ...Object.keys(BACKUP_TABLES).map((table) => exportedSource(table)),
  ...ITEM_RECORD_SOURCES,
];

export function clearedLibraryChanges(db: Database) {
  return db.delete(libraryChanges).where(
    notExists(
      db
        .select({ one: sql`1` })
        .from(exportRuns)
        .where(sql`${exportRuns.state} = 'running'`),
    ),
  );
}
