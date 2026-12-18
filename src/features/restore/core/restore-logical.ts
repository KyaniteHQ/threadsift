import { z } from "zod";

import { ATTEMPT_TABLES, TASK_ROLE } from "../../../core/contract/export-contract.ts";
import { OPEN_WORK_FIELD } from "../../../core/contract/open-work.ts";
import { isAbsent } from "../../../core/kernel/restore-rules.ts";
import { attemptFolder } from "../../export/core/export-format.ts";
import type { ZipSource } from "../../export/core/zip-read.ts";
import type { Row } from "./restore-lines.ts";
import { postTextRows } from "./restore-post-text.ts";
import { PagesSpent, replacedLookup, rowIdOf } from "./restore-replaced.ts";
import type { IndexEntry, ReplacedLookup } from "./restore-replaced.ts";
import type { Release } from "./restore-source.ts";

interface RecordStream {
  readonly table: string;
  readonly folder: number | null;
}

export interface LogicalWindow {
  readonly rows: ReadonlyArray<Row>;
  readonly lines: ReadonlyArray<number>;
  readonly classified: number;
}

const ITEM_KEYED: ReadonlySet<string> = new Set(
  ATTEMPT_TABLES.filter((table) => table !== "ai_tasks"),
);

const ItemId = z.object({ item_id: z.number().int() });

function itemIdOf(table: string, row: Readonly<Row>): number | null {
  if (table === "items") return rowIdOf(row);

  return ITEM_KEYED.has(table) ? ItemId.parse(row).item_id : null;
}

type RowClass =
  | { readonly logical: false }
  | { readonly logical: true; readonly attempt: number | null };

const SKIPPED: RowClass = { logical: false };

const ORDINARY: RowClass = { logical: true, attempt: null };

async function ordinaryClass(lookup: ReplacedLookup, table: string, row: Readonly<Row>) {
  if (table === "ai_tasks") {
    const triple = await lookup.taskRole(rowIdOf(row));

    return triple === null || triple.role === TASK_ROLE.kept ? ORDINARY : SKIPPED;
  }

  const item = itemIdOf(table, row);

  return item === null || (await lookup.entryOf(item)) === null ? ORDINARY : SKIPPED;
}

function chosen(entry: IndexEntry | null, folder: number): RowClass {
  return entry?.attempt === folder ? { logical: true, attempt: folder } : SKIPPED;
}

async function attemptClass(
  lookup: ReplacedLookup,
  { folder, table }: Readonly<{ folder: number; table: string }>,
  row: Readonly<Row>,
): Promise<RowClass> {
  if (table === "ai_tasks") {
    const triple = await lookup.taskRole(rowIdOf(row));

    return triple?.role === TASK_ROLE.winning
      ? chosen(await lookup.entryOf(triple.itemId), folder)
      : SKIPPED;
  }

  const item = itemIdOf(table, row);

  return chosen(item === null ? null : await lookup.entryOf(item), folder);
}

async function rowClass(
  lookup: ReplacedLookup | null,
  { folder, table }: Readonly<{ folder: number | null; table: string }>,
  row: Readonly<Row>,
): Promise<RowClass> {
  if (lookup === null) return ORDINARY;

  if (folder === null) return ordinaryClass(lookup, table, row);

  if (folder > 0) return attemptClass(lookup, { folder, table }, row);

  const item = table === "items" ? itemIdOf(table, row) : null;
  const entry = item === null ? null : await lookup.entryOf(item);

  return { logical: true, attempt: entry?.attempt ?? null };
}

async function classified(
  lookup: ReplacedLookup | null,
  stream: Readonly<RecordStream>,
  records: ReadonlyArray<Row>,
): Promise<ReadonlyArray<RowClass>> {
  const classes: Array<RowClass> = [];

  for (const row of records) {
    try {
      // oxlint-disable-next-line eslint/no-await-in-loop -- the lines are classified in order, and a line whose page lookup passes the unit's page limit ends the window before it.
      classes.push(await rowClass(lookup, stream, row));
    } catch (error) {
      if (!(error instanceof PagesSpent)) throw error;

      break;
    }
  }

  if (classes.length === 0 && records.length > 0) {
    throw new Error("No line of the window fits the page limit");
  }

  return classes;
}

export async function logicalWindow(
  source: Readonly<ZipSource>,
  release: Readonly<Release>,
  stream: Readonly<RecordStream>,
  records: ReadonlyArray<Row>,
): Promise<LogicalWindow> {
  const classes = await classified(replacedLookup(source, release), stream, records);
  const kept = classes.flatMap((found, line) => {
    const row = records[line];

    return found.logical && row !== undefined
      ? [{ row, line, prefix: found.attempt === null ? "" : attemptFolder(found.attempt) }]
      : [];
  });
  const rows = kept.map(({ row }) => row);

  return {
    rows:
      stream.table === "items"
        ? postTextRows(
            release.directory,
            rows,
            kept.map(({ prefix }) => prefix),
            release.manifest.format === 2,
          )
        : rows,
    lines: kept.map(({ line }) => line),
    classified: classes.length,
  };
}

export function openRecorded(
  { manifest }: Readonly<Release>,
  table: string,
  rows: ReadonlyArray<Row>,
): number {
  return manifest.format === 1 || table !== "items"
    ? 0
    : rows.filter((row) => !isAbsent(row[OPEN_WORK_FIELD])).length;
}
