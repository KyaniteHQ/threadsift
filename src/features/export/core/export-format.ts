import { sql } from "drizzle-orm";
import { z } from "zod";

import {
  ATTEMPT_TABLES,
  CATALOG_TABLES,
  REPLACED_ATTEMPTS,
  REPLACED_PAGES_MAX,
  REPLACED_TASK_IDS,
  REPLACED_TASK_PAGES_MAX,
  TASK_ROLES,
  WINNING_TABLES,
} from "../../../core/contract/export-contract.ts";
import type { ExportTally } from "../../../core/contract/export-contract.ts";
import { WholeCount } from "../../../core/contract/whole-count.ts";
import { BACKUP_TABLES } from "../../../core/kernel/backup-tables.ts";
import type { Database } from "../../../core/kernel/database.ts";
import type { ZipDirectory } from "./zip-read.ts";
import type { ZipFile } from "./zip.ts";

const EXPORT_FORMAT = 1;

const REPLACING_FORMAT = 2;

const TEXT = new TextEncoder();

const RECORD_FOLDER = "records/";

const MANIFEST_FILE = "threadsift.json";

const AGAIN_FOLDER = "again/";

const Id = z.number().int().positive();

const BOTH_FORMATS = {
  migration: z.string().nullable(),
  tables: z
    .record(
      z.string(),
      z.object({ files: z.array(z.string()).readonly(), rows: WholeCount }).readonly(),
    )
    .readonly(),
  sequences: z.record(z.string(), WholeCount).readonly(),
};

const PAGE = { first: Id, last: Id, count: z.number().int().min(1) };

const ReplacedSchema = z
  .object({
    items: WholeCount,
    openItems: WholeCount,
    digests: WholeCount,
    records: z
      .array(
        z
          .object({
            folder: z.number().int().min(0).max(REPLACED_ATTEMPTS),
            table: z.enum(WINNING_TABLES),
            files: z.number().int().min(1),
            rows: WholeCount,
          })
          .readonly(),
      )
      .max(CATALOG_TABLES.length + REPLACED_ATTEMPTS * ATTEMPT_TABLES.length)
      .readonly(),
    index: z.array(z.object(PAGE).readonly()).min(1).max(REPLACED_PAGES_MAX).readonly(),
    tasks: z
      .array(z.object({ ...PAGE, kept: WholeCount }).readonly())
      .max(REPLACED_TASK_PAGES_MAX)
      .readonly(),
  })
  .readonly();

export const ManifestSchema = z
  .discriminatedUnion("format", [
    z.object({
      format: z.literal(EXPORT_FORMAT),
      ...BOTH_FORMATS,
      openItems: WholeCount.optional(),
      recordsOpenWork: z.literal(true).optional(),
    }),
    z.object({
      format: z.literal(REPLACING_FORMAT),
      ...BOTH_FORMATS,
      openItems: WholeCount,
      recordsOpenWork: z.literal(true),
      replaced: ReplacedSchema,
    }),
  ])
  .readonly();

export type Manifest = z.infer<typeof ManifestSchema>;

export type Replaced = z.infer<typeof ReplacedSchema>;

export const IndexPageSchema = z
  .array(z.tuple([Id, z.number().int().min(1).max(REPLACED_ATTEMPTS), WholeCount, WholeCount]))
  .min(1)
  .readonly();

export const TaskPageSchema = z
  .array(z.tuple([Id, Id, z.literal(TASK_ROLES)]))
  .min(1)
  .max(REPLACED_TASK_IDS)
  .readonly();

type WrittenManifest = Extract<Manifest, { format: typeof EXPORT_FORMAT }> &
  Readonly<{ exportedAt: string; openItems: number; recordsOpenWork: true }>;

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

export function againRecordPath(folder: number, table: string, number: number): string {
  const attempt = folder === 0 ? "" : `${String(folder)}/`;

  return `${AGAIN_FOLDER}${attempt}${recordPath(table, number)}`;
}

export function replacedRecordFiles(replaced: Readonly<Replaced>) {
  return replaced.records.flatMap(({ folder, table, files }) =>
    Array.from({ length: files }, (_, at) => ({
      folder,
      table,
      path: againRecordPath(folder, table, at + 1),
    })),
  );
}

export function againIndexPath(number: number): string {
  return `${AGAIN_FOLDER}index.${String(number)}.json`;
}

export function againTasksPath(number: number): string {
  return `${AGAIN_FOLDER}tasks.${String(number)}.json`;
}

export function attemptFolder(attempt: number): string {
  return `${AGAIN_FOLDER}${String(attempt)}/`;
}

export function isAgainName(directory: Readonly<ZipDirectory>, name: string): boolean {
  return name.startsWith(`${directory.root}/${AGAIN_FOLDER}`);
}

const REPLACED_FILE =
  /^again\/(?:(?<pages>index|tasks)\.(?<page>[1-9][0-9]*)\.json|(?:(?<folder>[1-9][0-9]*)\/)?records\/(?<table>[a-z_]+)\.(?<file>[1-9][0-9]*)\.jsonl)$/u;

export function replacedFileCount({ records, index, tasks }: Readonly<Replaced>): number {
  return records.reduce((count, { files }) => count + files, index.length + tasks.length);
}

export function namesReplacedFile(
  { records, index, tasks }: Readonly<Replaced>,
  key: string,
): boolean {
  const groups = REPLACED_FILE.exec(key)?.groups;

  if (groups?.["pages"] !== undefined) {
    return Number(groups["page"]) <= (groups["pages"] === "index" ? index : tasks).length;
  }

  const folder = Number(groups?.["folder"] ?? 0);
  const file = Number(groups?.["file"]);

  return records.some(
    (record) =>
      record.folder === folder && record.table === groups?.["table"] && file <= record.files,
  );
}

const ATTEMPT_FILE = /^again\/(?<attempt>[1-9][0-9]*)\/(?<key>items\/.+)$/u;

export function attemptFileOf(key: string): { attempt: number; key: string } | null {
  const groups = ATTEMPT_FILE.exec(key)?.groups;
  const attempt = Number(groups?.["attempt"]);
  const file = groups?.["key"];

  return file === undefined || attempt > REPLACED_ATTEMPTS ? null : { attempt, key: file };
}

export function recordTableOf(directory: Readonly<ZipDirectory>, name: string): string | null {
  const prefix = `${directory.root}/${RECORD_FOLDER}`;

  return name.startsWith(prefix) ? (name.slice(prefix.length).split(".")[0] ?? "") : null;
}

export async function appliedMigration(db: Database): Promise<string | null> {
  const [migration] = await db
    .select({ name: sql<string | null>`max(name)` })
    .from(sql`d1_migrations`);

  return migration?.name ?? null;
}

export async function manifestFile(
  db: Database,
  { createdAt, tally }: Readonly<{ createdAt: number; tally: ExportTally }>,
): Promise<ZipFile> {
  const sequences = await db
    .select({ name: sql<string>`name`, seq: sql<number>`seq` })
    .from(sql`sqlite_sequence`)
    .orderBy(sql`name`);

  const tables = Object.keys(BACKUP_TABLES).map((table) => {
    const counted = tally.tables[table] ?? { files: 0, rows: 0 };

    return [
      table,
      {
        files: Array.from({ length: counted.files }, (_, at) => recordPath(table, at + 1)),
        rows: counted.rows,
      },
    ] as const;
  });

  const manifest: WrittenManifest = {
    format: EXPORT_FORMAT,
    exportedAt: new Date(createdAt).toISOString(),
    migration: await appliedMigration(db),
    tables: Object.fromEntries(tables),
    sequences: Object.fromEntries(
      sequences
        .filter(({ name }) => Object.hasOwn(BACKUP_TABLES, name))
        .map(({ name, seq }) => [name, seq] as const),
    ),
    openItems: tally.openItems,
    recordsOpenWork: true,
  };

  return {
    name: manifestName(exportRootName(createdAt)),
    bytes: TEXT.encode(`${JSON.stringify(manifest, null, 2)}\n`),
  };
}
