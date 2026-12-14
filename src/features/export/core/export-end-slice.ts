import { getTableConfig } from "drizzle-orm/sqlite-core";
import type { SQLiteTable } from "drizzle-orm/sqlite-core";
import { z } from "zod";

import {
  ATTEMPT_TABLES,
  EXPORT_SLICE_BYTES,
  EXPORT_SLICE_ITEMS,
  REPLACED_TASK_IDS,
} from "../../../core/contract/export-contract.ts";
import type {
  ReplacedTally,
  ReplacementRefusal,
  WINNING_TABLES,
} from "../../../core/contract/export-contract.ts";
import { RESTORE_ID_LIMIT, RESTORE_LINE_BYTES } from "../../../core/contract/restore-contract.ts";
import type { Ports } from "../../../core/kernel/ports.ts";
import {
  aiTasks,
  digests,
  githubRepos,
  itemTags,
  items as itemTable,
  media,
  tags,
  threadComments,
  threads,
  topics,
} from "../../../core/kernel/schema.ts";
import { OBJECT_ROWS, PRIVATE_ROWS, SEEN_CHUNK_IDS } from "./export-chunks.ts";
import type { ChunkList, ChunkStore } from "./export-chunks.ts";
import { againRecordPath } from "./export-format.ts";
import { storableRow } from "./export-record-line.ts";
import { recordEntries } from "./export-records.ts";
import type { RecordRow } from "./export-records.ts";
import type { Published } from "./export-stamp.ts";
import type { TaskRunList } from "./export-task-runs.ts";
import type { ZipFile } from "./zip.ts";

const TEXT = new TextEncoder();

export const SLICE_STATEMENTS = 900;

export const PLAN_STATEMENTS = 24;

export const PUBLISH_STATEMENTS = 5;

export const FINALIZE_STATEMENTS = 3;

export const ITEM_ROWS = 5 * (SEEN_CHUNK_IDS + OBJECT_ROWS);

export const RUN_ROWS = 2 * (SEEN_CHUNK_IDS + OBJECT_ROWS);

export const PUBLISH_ROWS =
  4 * (REPLACED_TASK_IDS + 2 * OBJECT_ROWS) + SEEN_CHUNK_IDS + OBJECT_ROWS;

export type WinningTable = (typeof WINNING_TABLES)[number];

export const CHILD_TABLES = [
  ...ATTEMPT_TABLES.filter((table) => table !== "ai_tasks"),
  "ai_tasks",
] as const satisfies ReadonlyArray<WinningTable>;

type Records = ReplacedTally["records"];

export class ExportReplacementRefused extends Error {
  readonly itemId: number | null;
  readonly reason: ReplacementRefusal;

  constructor(reason: ReplacementRefusal, itemId: number | null) {
    super(`The Items that changed during the Export cannot be written: ${reason}`);
    this.reason = reason;
    this.itemId = itemId;
  }
}

export interface AgainWriter {
  readonly used: () => number;
  readonly fits: (bytes: number) => boolean;
  readonly line: (
    place: readonly [folder: number, table: WinningTable],
    record: RecordRow,
    itemId: number | null,
  ) => boolean;
  readonly file: (name: string, bytes: Uint8Array) => boolean;
  readonly take: (files: ReadonlyArray<ZipFile>) => void;
  readonly records: (records: Records) => Records;
  readonly files: () => ReadonlyArray<ZipFile>;
}

interface Lines {
  readonly folder: number;
  readonly table: WinningTable;
  readonly lines: ReadonlyArray<Uint8Array>;
}

function counted(
  records: Records,
  {
    folder,
    table,
    lines,
  }: Readonly<{ folder: number; table: WinningTable; lines: ReadonlyArray<Uint8Array> }>,
) {
  const before = records.find((record) => record.folder === folder && record.table === table);
  const entries = recordEntries(lines);
  const files = before?.files ?? 0;
  const record = {
    folder,
    table,
    files: files + entries.length,
    rows: (before?.rows ?? 0) + lines.length,
  };

  return {
    entries: entries.map((bytes, at) => ({ number: files + at + 1, bytes })),
    records:
      before === undefined
        ? [...records, record]
        : records.map((held) => (held === before ? record : held)),
  };
}

function flushed(root: string, held: ReadonlyArray<Readonly<Lines>>, records: Records) {
  let next = records;
  const files: Array<ZipFile> = [];

  for (const lines of held) {
    const done = counted(next, lines);

    next = done.records;
    files.push(
      ...done.entries.map(({ number, bytes }) => ({
        name: `${root}/${againRecordPath(lines.folder, lines.table, number)}`,
        bytes,
      })),
    );
  }

  return { records: next, files };
}

const WINNING_SCHEMA = {
  items: itemTable,
  topics,
  tags,
  github_repos: githubRepos,
  threads,
  thread_comments: threadComments,
  media,
  ai_tasks: aiTasks,
  digests,
  item_tags: itemTags,
} satisfies Record<WinningTable, SQLiteTable>;

const ID_COLUMNS: ReadonlyMap<string, ReadonlyArray<string>> = new Map(
  Object.entries(WINNING_SCHEMA).map(([table, schema]) => [
    table,
    getTableConfig(schema)
      .columns.filter(({ primary, columnType }) => primary && columnType === "SQLiteInteger")
      .map(({ name }) => name),
  ]),
);

const IdCell = z.number().int().max(RESTORE_ID_LIMIT).nullable();

export function isReadableId(id: number): boolean {
  return IdCell.safeParse(id).success;
}

function readableIds(table: WinningTable, record: RecordRow): boolean {
  return (ID_COLUMNS.get(table) ?? []).every((column) => IdCell.safeParse(record[column]).success);
}

function checkedLine(table: WinningTable, record: RecordRow, itemId: number | null): Uint8Array {
  const bytes = TEXT.encode(`${JSON.stringify(record)}\n`);

  if (bytes.length > RESTORE_LINE_BYTES) throw new ExportReplacementRefused("line", itemId);
  if (!readableIds(table, record)) {
    throw new ExportReplacementRefused(table === "ai_tasks" ? "task-id" : "line", itemId);
  }
  if (!storableRow(table, record)) throw new ExportReplacementRefused("file-key", itemId);

  return bytes;
}

export function againWriter(root: string, start: number): AgainWriter {
  let used = start;
  const written: Array<ZipFile> = [];
  const pending = new Map<
    string,
    { folder: number; table: WinningTable; lines: Array<Uint8Array> }
  >();
  const fits = (bytes: number) => used === 0 || used + bytes <= EXPORT_SLICE_BYTES;

  return {
    used: () => used,
    fits,
    line: ([folder, table], record, itemId) => {
      const bytes = checkedLine(table, record, itemId);

      if (!fits(bytes.length)) return false;

      const key = `${String(folder)}/${table}`;
      const held = pending.get(key) ?? { folder, table, lines: [] };

      held.lines.push(bytes);
      pending.set(key, held);
      used += bytes.length;

      return true;
    },
    file: (name, bytes) => {
      if (!fits(bytes.length)) return false;

      written.push({ name: `${root}/${name}`, bytes });
      used += bytes.length;

      return true;
    },
    take: (files) => {
      written.push(...files);
      used = files.reduce((sum, { bytes }) => sum + bytes.length, used);
    },
    records: (records) => {
      const done = flushed(root, [...pending.values()], records);

      pending.clear();
      written.push(...done.files);

      return done.records;
    },
    files: () => [...written],
  };
}

export interface EndContext {
  readonly ports: Readonly<Pick<Ports, "db" | "files">>;
  readonly root: string;
  readonly createdAt: number;
  readonly writer: AgainWriter;
  readonly store: ChunkStore;
  readonly seenItems: ChunkList;
  readonly seenDigests: ChunkList;
  readonly taskRuns: TaskRunList;
  readonly tasks: ChunkList;
  readonly misses: ReplacedTally["misses"];
}

export interface EndProgress {
  readonly position: number;
  readonly cursor: number;
  readonly replaced: ReplacedTally;
  readonly items: number;
  readonly statements: number;
  readonly listedAt: number | null;
  readonly published: Published;
  readonly full: boolean;
  readonly finished: boolean;
}

export function roomFor(
  { writer, store }: Readonly<Pick<EndContext, "writer" | "store">>,
  progress: Readonly<EndProgress>,
  {
    statements,
    items = 0,
    rows = 0,
  }: Readonly<{ statements: number; items?: number; rows?: number }>,
): boolean {
  return (
    progress.statements + statements <= SLICE_STATEMENTS &&
    progress.items + items <= EXPORT_SLICE_ITEMS &&
    writer.used() < EXPORT_SLICE_BYTES &&
    store.spent() + rows <= PRIVATE_ROWS
  );
}

export function spent(progress: Readonly<EndProgress>, statements: number): EndProgress {
  return { ...progress, statements: progress.statements + statements };
}

export function paused(progress: Readonly<EndProgress>): EndProgress {
  return { ...progress, full: true };
}
