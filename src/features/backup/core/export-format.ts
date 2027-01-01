import { sql } from "drizzle-orm";
import { z } from "zod";

import {
  ChangeRecordsSchema,
  FilePassesSchema,
  EXPORT_CHANGE_PASSES,
} from "../../../core/contract/export-contract.ts";
import type { ExportTally } from "../../../core/contract/export-contract.ts";
import { WholeCount } from "../../../core/contract/whole-count.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { BACKUP_TABLES, backupTable } from "./backup-tables.ts";
import type { ZipDirectory } from "./zip-read.ts";
import type { ZipFile } from "./zip.ts";

const EXPORT_FORMAT = 4;

const TEXT = new TextEncoder();

const RECORD_FOLDER = "records/";

const MANIFEST_FILE = "threadsift.json";

export const CHANGES_FOLDER = "changes/";

const TableEntrySchema = z
  .object({
    files: z.array(z.string()).readonly(),
    rows: WholeCount,
    columns: z.array(z.string()).readonly(),
    optional: z.array(z.string()).readonly(),
  })
  .readonly();

export const ManifestSchema = z
  .object({
    format: z.literal(EXPORT_FORMAT),
    migration: z.string().nullable(),
    tables: z.record(z.string(), TableEntrySchema).readonly(),
    sequences: z.record(z.string(), WholeCount).readonly(),
    openItems: WholeCount,
    filePasses: FilePassesSchema,
    changes: z
      .array(ChangeRecordsSchema)
      .max(EXPORT_CHANGE_PASSES * Object.keys(BACKUP_TABLES).length)
      .readonly(),
  })
  .readonly();

export type Manifest = z.infer<typeof ManifestSchema>;

function exportDay(createdAt: number): string {
  return new Date(createdAt).toISOString().slice(0, 10);
}

export function exportRootName(createdAt: number): string {
  return `threadsift-${exportDay(createdAt)}`;
}

export function manifestName(root: string): string {
  return `${root}/${MANIFEST_FILE}`;
}

export function recordPath(table: string, number: number): string {
  return `${RECORD_FOLDER}${table}.${String(number)}.jsonl`;
}

export function passFolder(pass: number): string {
  return `${CHANGES_FOLDER}${String(pass)}/`;
}

export function changeRecordPath(pass: number, table: string, number: number): string {
  return `${passFolder(pass)}${recordPath(table, number)}`;
}

export interface NumberedRecordFile {
  readonly table: string;
  readonly pass: number | null;
  readonly number: number;
}

const RECORD_FILE =
  /^(?:changes\/(?<pass>[1-9][0-9]*)\/)?records\/(?<table>[a-z_]+)\.(?<file>[1-9][0-9]*)\.jsonl$/u;

export function recordFileOf(
  { tables, changes }: Readonly<Pick<Manifest, "tables" | "changes">>,
  key: string,
): NumberedRecordFile | null {
  const groups = RECORD_FILE.exec(key)?.groups;
  const table = groups?.["table"];
  const number = Number(groups?.["file"]);
  const pass = groups?.["pass"] === undefined ? null : Number(groups["pass"]);

  if (table === undefined) return null;

  const files =
    pass === null
      ? (tables[table]?.files.length ?? 0)
      : (changes.find((held) => held.pass === pass && held.table === table)?.files ?? 0);

  return number > files ? null : { table, pass, number };
}

export function changeRecordPaths({ changes }: Readonly<Pick<Manifest, "changes">>) {
  return changes.flatMap(({ pass, table, files }) =>
    Array.from({ length: files }, (_, at) => changeRecordPath(pass, table, at + 1)),
  );
}

const CHANGED_FILE = /^changes\/(?<pass>[1-9][0-9]*)\/(?<key>items\/.+)$/u;

export function storedFileOf(key: string): { readonly key: string; readonly pass: number } {
  const groups = CHANGED_FILE.exec(key)?.groups;
  const pass = Number(groups?.["pass"]);

  return groups === undefined || pass > EXPORT_CHANGE_PASSES
    ? { key, pass: 0 }
    : { key: groups["key"] ?? key, pass };
}

const RECORD_NAME = /^(?:changes\/[1-9][0-9]*\/)?records\/(?<table>[^.]*)/u;

export function recordTableOf(directory: Readonly<ZipDirectory>, name: string): string | null {
  const prefix = `${directory.root}/`;

  return name.startsWith(prefix)
    ? (RECORD_NAME.exec(name.slice(prefix.length))?.groups?.["table"] ?? null)
    : null;
}

export type TableLayout = Pick<z.infer<typeof TableEntrySchema>, "columns" | "optional">;

function layoutOf(table: string): TableLayout {
  const { columns, optional = [] } = backupTable(table);

  return { columns, optional };
}

export function buildLayout(newestMigration: string): string {
  const tables = Object.keys(BACKUP_TABLES).map((table) => [table, layoutOf(table)] as const);

  return JSON.stringify([newestMigration, EXPORT_FORMAT, tables]);
}

function sameNames(held: ReadonlyArray<string>, built: ReadonlyArray<string>): boolean {
  const names = new Set(held);

  return held.length === built.length && built.every((name) => names.has(name));
}

export function tableOfOtherBuild({ tables }: Readonly<Pick<Manifest, "tables">>): string | null {
  const other = Object.entries(tables).find(([table, { columns, optional }]) => {
    if (!Object.hasOwn(BACKUP_TABLES, table)) return false;

    const built = layoutOf(table);

    return !sameNames(columns, built.columns) || !sameNames(optional, built.optional);
  });

  return other?.[0] ?? null;
}

export const NEWEST_APPLIED = sql<string | null>`(select max(name) from d1_migrations)`;

export function migrationRead(db: Database) {
  return db.select({ name: NEWEST_APPLIED }).from(sql`(select 1)`);
}

export interface Manifested {
  readonly createdAt: number;
  readonly tally: ExportTally;
}

export async function manifestFile(
  db: Database,
  { createdAt, tally }: Manifested,
): Promise<ZipFile> {
  const [counters, [migration]] = await db.batch([
    db
      .select({ name: sql<string>`name`, seq: sql<number>`seq` })
      .from(sql`sqlite_sequence`)
      .orderBy(sql`name`),
    migrationRead(db),
  ]);

  const sequences = counters.filter(({ name }) => Object.hasOwn(BACKUP_TABLES, name));
  const tables = Object.keys(BACKUP_TABLES).map((table) => {
    const counted = tally.tables[table] ?? { files: 0, rows: 0 };

    return [
      table,
      {
        files: Array.from({ length: counted.files }, (_, at) => recordPath(table, at + 1)),
        rows: counted.rows,
        ...layoutOf(table),
      },
    ] as const;
  });

  const manifest: Manifest = {
    format: EXPORT_FORMAT,
    migration: migration?.name ?? null,
    tables: Object.fromEntries(tables),
    sequences: Object.fromEntries(sequences.map(({ name, seq }) => [name, seq] as const)),
    openItems: tally.openItems,
    filePasses: tally.changes.filePasses,
    changes: tally.changes.records,
  };

  return {
    name: manifestName(exportRootName(createdAt)),
    bytes: TEXT.encode(`${JSON.stringify(manifest, null, 2)}\n`),
  };
}
