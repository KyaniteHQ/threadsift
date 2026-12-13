import { eq, sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";

import {
  CursorSchema,
  RESTORE_BIND_BYTES,
  RESTORE_LINE_BYTES,
  RESTORE_UNIT_BYTES,
  RESTORE_UNIT_LINES,
  OPEN_RECORDED,
  entering,
  missingTopicTally,
} from "../../../core/contract/restore-contract.ts";
import type { Cursor } from "../../../core/contract/restore-contract.ts";
import type { JobOutcome, JobPorts } from "../../../core/kernel/job-outcome.ts";
import { restoreRuns } from "../../../core/kernel/schema.ts";
import type { RestoreRow } from "../../../core/kernel/schema.ts";
import { replacedRecordFiles } from "../../export/core/export-format.ts";
import { bytesAt, entrySpan } from "../../export/core/zip-read.ts";
import type { ZipEntry, ZipSource } from "../../export/core/zip-read.ts";
import { rowsOf, completeLines, consumedBytes } from "./restore-lines.ts";
import type { Lines } from "./restore-lines.ts";
import { logicalWindow, openRecorded } from "./restore-logical.ts";
import { RESTORE_ORDER } from "./restore-registry.ts";
import type { TableSpec } from "./restore-registry.ts";
import { checkedOneRow, insertRows, knownTable, parkPages, rowRuns } from "./restore-rows.ts";
import type { Release } from "./restore-source.ts";
import { steppedUnit, tallied } from "./restore-unit.ts";

interface Opened {
  readonly file: number;
  readonly entry: NonNullable<Cursor["entry"]>;
  readonly offset: number;
  readonly line: number;
}

interface RecordFile {
  readonly table: string;
  readonly folder: number | null;
  readonly entry: ZipEntry;
}

export function recordFiles({ directory, manifest }: Readonly<Release>): ReadonlyArray<RecordFile> {
  const entries = new Map(directory.entries.map((entry) => [entry.name, entry]));
  const named = (path: string) => {
    const entry = entries.get(`${directory.root}/${path}`);

    if (entry === undefined) throw new Error("A record file of the zip is missing");

    return entry;
  };
  const again = manifest.format === 1 ? [] : replacedRecordFiles(manifest.replaced);

  return RESTORE_ORDER.flatMap((table) => {
    const listed = manifest.tables[table];
    const ordinary: ReadonlyArray<RecordFile> =
      listed === undefined || listed.rows === 0
        ? []
        : listed.files.map((file) => ({ table, folder: null, entry: named(file) }));
    const winning = again
      .filter((file) => file.table === table)
      .toSorted((left, right) => left.folder - right.folder)
      .map(({ folder, path }) => ({ table, folder, entry: named(path) }));

    return ordinary.concat(winning);
  });
}

async function opened(
  source: Readonly<ZipSource>,
  cursor: Readonly<Cursor>,
  files: ReadonlyArray<RecordFile>,
): Promise<Opened | null> {
  const { entry } = cursor;

  if (entry !== null && cursor.offset < entry.size) {
    const listed = files[cursor.file];
    const start = listed === undefined ? null : (await entrySpan(source, listed.entry)).start;

    if (
      listed?.table !== entry.table ||
      listed.entry.size !== entry.size ||
      start !== entry.start
    ) {
      throw new Error("The cursor names another record file than the zip holds at its place");
    }

    return { file: cursor.file, entry, offset: cursor.offset, line: cursor.line };
  }

  const from = entry === null ? cursor.file : cursor.file + 1;
  const file = files.findIndex((listed, at) => at >= from && listed.entry.size > 0);
  const listed = files[file];

  if (listed === undefined) return null;

  return {
    file,
    entry: {
      table: listed.table,
      start: (await entrySpan(source, listed.entry)).start,
      size: listed.entry.size,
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

function runWrites(
  { db }: JobPorts,
  run: Readonly<RestoreRow>,
  release: Readonly<Release>,
  spec: Readonly<TableSpec>,
  runs: Awaited<ReturnType<typeof rowRuns>>,
) {
  const written = spec.singleton === "reset" ? checkedOneRow(runs) : runs;

  return written.flatMap((part) => {
    const inserted = sql`changes()`;
    const open = openRecorded(release, spec.name, part.records);
    const counts: Array<[string, SQL | number]> = [[spec.name, inserted]];
    if (part.missingTopic) counts.push([missingTopicTally(spec.name), inserted]);
    if (open > 0) counts.push([OPEN_RECORDED, open]);
    return [
      insertRows(db, spec, part.records),
      db
        .update(restoreRuns)
        .set({
          restored: tallied("restored", counts),
          dropped: tallied("dropped", [[spec.name, sql`${part.records.length} - changes()`]]),
        })
        .where(eq(restoreRuns.id, run.id)),
    ];
  });
}

export async function tablesUnit(
  ports: JobPorts,
  run: Readonly<RestoreRow>,
  source: Readonly<ZipSource>,
  release: Readonly<Release>,
): Promise<JobOutcome> {
  const { db } = ports;
  const files = recordFiles(release);
  const at = await opened(source, CursorSchema.parse(JSON.parse(run.cursor)), files);
  const stream = at === null ? undefined : files[at.file];

  if (at === null || stream === undefined) {
    return steppedUnit(db, run, entering("files"));
  }

  const spec = knownTable(at.entry.table);

  const window = await windowLines(source, at);
  const logical = await logicalWindow(source, release, stream, rowsOf(window.lines));
  const runs = logical.rows.length === 0 ? [] : await rowRuns(db, spec, logical.rows);
  const size = runs.reduce((count, part) => count + part.records.length, 0);
  const physical = logical.lines[size] ?? logical.classified;
  const next: Cursor = {
    file: at.file,
    entry: at.entry,
    offset: at.offset + consumedBytes(window, physical),
    line: at.line + physical,
  };
  const writes = runWrites(ports, run, release, spec, runs);
  const taken = runs.flatMap((part) => part.records);

  return steppedUnit(db, run, { cursor: JSON.stringify(next) }, [
    ...writes,
    ...(await parkPages(db, spec, taken)),
  ]);
}
