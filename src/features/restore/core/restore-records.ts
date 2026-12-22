import { eq, sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";

import {
  CountsSchema,
  CursorSchema,
  RESTORE_BIND_BYTES,
  RESTORE_LINE_BYTES,
  RESTORE_UNIT_BYTES,
  RESTORE_UNIT_LINES,
  OPEN_RECORDED,
  entering,
} from "../../../core/contract/restore-contract.ts";
import type { Cursor } from "../../../core/contract/restore-contract.ts";
import type { Database } from "../../../core/kernel/database.ts";
import type { JobOutcome, JobPorts, JobWrites } from "../../../core/kernel/job-outcome.ts";
import {
  NEW_DATABASE_IDENTITY,
  RENAMED_TALLY,
  databaseIdentity,
  restoreRuns,
} from "../../../core/kernel/schema.ts";
import type { RestoreRow } from "../../../core/kernel/schema.ts";
import { bytesAt, entrySpan } from "../../export/core/zip-read.ts";
import type { ZipSource } from "../../export/core/zip-read.ts";
import { resetCheckProgress } from "../../x/core/x-check.ts";
import { survivingRows } from "./restore-changes.ts";
import { rowsOf, completeLines } from "./restore-lines.ts";
import type { Lines, Row } from "./restore-lines.ts";
import { firstRecordFile } from "./restore-record-entries.ts";
import type { RecordFile } from "./restore-record-entries.ts";
import type { TableSpec } from "./restore-registry.ts";
import { checkedOneRow, insertRows, knownTable, openRows, restoredPages } from "./restore-rows.ts";
import type { Release } from "./restore-source.ts";
import { steppedUnit, tallied } from "./restore-unit.ts";

interface Opened {
  readonly file: RecordFile;
  readonly entry: NonNullable<Cursor["entry"]>;
  readonly offset: number;
  readonly line: number;
}

async function opened(
  source: Readonly<ZipSource>,
  release: Readonly<Release>,
  cursor: Readonly<Cursor>,
): Promise<Opened | null> {
  const { entry } = cursor;

  if (entry !== null && cursor.offset < entry.size) {
    const file = firstRecordFile(release, ({ position }) => position === cursor.file);
    const start = file === null ? null : (await entrySpan(source, file.entry)).start;

    if (file?.table !== entry.table || file.entry.size !== entry.size || start !== entry.start) {
      throw new Error("The cursor names another record file than the zip holds at its place");
    }

    return { file, entry, offset: cursor.offset, line: cursor.line };
  }

  const from = entry === null ? cursor.file : cursor.file + 1;
  const file = firstRecordFile(
    release,
    ({ position, entry: held }) => position >= from && held.size > 0,
  );

  if (file === null) return null;

  return {
    file,
    entry: {
      table: file.table,
      start: (await entrySpan(source, file.entry)).start,
      size: file.entry.size,
    },
    offset: 0,
    line: 0,
  };
}

async function windowLines(
  source: Readonly<ZipSource>,
  { entry, offset }: Readonly<Pick<Opened, "entry" | "offset">>,
  length: number = Math.min(RESTORE_UNIT_BYTES, entry.size - offset),
): Promise<Lines> {
  const window = await bytesAt(source, entry.start + offset, length);
  const final = offset + length >= entry.size;

  const found = completeLines(window, {
    final,
    limit: RESTORE_UNIT_LINES,
    bytes: RESTORE_BIND_BYTES,
  });

  if (found.lines.length > 0 || final) return found;

  if (length >= RESTORE_LINE_BYTES) {
    throw new Error("A record line is longer than the format allows");
  }

  return windowLines(source, { entry, offset }, Math.min(length * 2, entry.size - offset));
}

function renamedLibrary(run: Readonly<RestoreRow>): boolean {
  return (CountsSchema.parse(JSON.parse(run.restored))[RENAMED_TALLY] ?? 0) > 0;
}

function renaming(db: Database, run: Readonly<RestoreRow>, inserts: SQL) {
  return [
    db
      .update(databaseIdentity)
      .set({ value: NEW_DATABASE_IDENTITY, noOlderOn: null })
      .where(inserts),
    db
      .update(restoreRuns)
      .set({ restored: tallied("restored", [[RENAMED_TALLY, sql`changes()`]]), wrote: true })
      .where(eq(restoreRuns.id, run.id)),
    resetCheckProgress(db, inserts),
  ];
}

function namedWrites(
  db: Database,
  run: Readonly<RestoreRow>,
  spec: Readonly<TableSpec>,
  writes: JobWrites,
): JobWrites {
  if (writes.length === 0 || renamedLibrary(run)) return writes;

  if (spec.singleton !== null) {
    return [...renaming(db, run, sql`not exists (select 1 from ${spec.table})`), ...writes];
  }

  return [
    ...writes,
    ...renaming(
      db,
      run,
      sql`exists (select 1 from ${restoreRuns}, json_each(${restoreRuns.restored}) as tally where ${restoreRuns.id} = ${run.id} and tally.key = ${spec.name} and tally.value > 0)`,
    ),
  ];
}

function recordWrites(
  db: Database,
  run: Readonly<RestoreRow>,
  spec: Readonly<TableSpec>,
  records: ReadonlyArray<Row>,
): JobWrites {
  if (spec.singleton === "reset") {
    checkedOneRow(records);

    return [];
  }

  if (records.length === 0) return [];

  const open = openRows(spec, records);
  const counts: ReadonlyArray<readonly [string, SQL | number]> = [
    [spec.name, sql`changes()`],
    ...(open > 0 ? [[OPEN_RECORDED, open] as const] : []),
  ];

  return [
    insertRows(db, spec, records),
    db
      .update(restoreRuns)
      .set({
        restored: tallied("restored", counts),
        dropped: tallied("dropped", [[spec.name, sql`${records.length} - changes()`]]),
      })
      .where(eq(restoreRuns.id, run.id)),
  ];
}

export async function tablesUnit(
  ports: JobPorts,
  run: Readonly<RestoreRow>,
  source: Readonly<ZipSource>,
  release: Readonly<Release>,
): Promise<JobOutcome> {
  const { db } = ports;
  const at = await opened(source, release, CursorSchema.parse(JSON.parse(run.cursor)));

  if (at === null) return steppedUnit(db, run, entering("files", run.generationFiles));

  const spec = knownTable(at.entry.table);
  const window = await windowLines(source, at);
  const records = release.manifest.changes.some(({ table }) => table === spec.name)
    ? await survivingRows(db, at.file, window.lines)
    : rowsOf(window.lines);
  const next: Cursor = {
    file: at.file.position,
    entry: at.entry,
    offset: at.offset + window.consumed,
    line: at.line + window.lines.length,
  };

  return steppedUnit(db, run, { cursor: JSON.stringify(next) }, [
    ...namedWrites(db, run, spec, recordWrites(db, run, spec, records)),
    ...(await restoredPages(db, spec, records)),
  ]);
}
