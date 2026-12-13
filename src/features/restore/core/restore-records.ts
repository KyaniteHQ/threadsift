import { eq, sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";

import {
  CursorSchema,
  RESTORE_BIND_BYTES,
  RESTORE_LINE_BYTES,
  RESTORE_UNIT_BYTES,
  RESTORE_UNIT_LINES,
  entering,
  missingTopicTally,
} from "../../../core/contract/restore-contract.ts";
import type { Cursor } from "../../../core/contract/restore-contract.ts";
import type { JobOutcome, JobPorts } from "../../../core/kernel/job-outcome.ts";
import { restoreRuns } from "../../../core/kernel/schema.ts";
import type { RestoreRow } from "../../../core/kernel/schema.ts";
import { bytesAt, entrySpan } from "../../export/core/zip-read.ts";
import type { ZipEntry, ZipSource } from "../../export/core/zip-read.ts";
import { rowsOf, completeLines, consumedBytes } from "./restore-lines.ts";
import type { Lines } from "./restore-lines.ts";
import { postTextRows } from "./restore-post-text.ts";
import { RESTORE_ORDER } from "./restore-registry.ts";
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
  readonly entry: ZipEntry;
}

export function recordFiles({ directory, manifest }: Readonly<Release>): ReadonlyArray<RecordFile> {
  const entries = new Map(directory.entries.map((entry) => [entry.name, entry]));

  return RESTORE_ORDER.flatMap((table) => {
    const listed = manifest.tables[table];

    return listed === undefined || listed.rows === 0
      ? []
      : listed.files.map((file) => {
          const entry = entries.get(`${directory.root}/${file}`);

          if (entry === undefined) throw new Error("A record file of the zip is missing");

          return { table, entry };
        });
  });
}

async function opened(
  source: Readonly<ZipSource>,
  cursor: Readonly<Cursor>,
  release: Readonly<Release>,
): Promise<Opened | null> {
  const { entry } = cursor;

  if (entry !== null && cursor.offset < entry.size) {
    return { file: cursor.file, entry, offset: cursor.offset, line: cursor.line };
  }

  const files = recordFiles(release);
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

export async function tablesUnit(
  ports: JobPorts,
  run: Readonly<RestoreRow>,
  source: Readonly<ZipSource>,
  release: Readonly<Release>,
): Promise<JobOutcome> {
  const { db } = ports;
  const at = await opened(source, CursorSchema.parse(JSON.parse(run.cursor)), release);

  if (at === null) {
    return steppedUnit(db, run, entering("files"));
  }

  const spec = knownTable(at.entry.table);

  const window = await windowLines(source, at);
  const records = rowsOf(window.lines);
  const rows = spec.name === "items" ? postTextRows(release.directory, records) : records;
  const runs = await rowRuns(db, spec, rows);
  const size = runs.reduce((count, part) => count + part.records.length, 0);
  const next: Cursor = {
    file: at.file,
    entry: at.entry,
    offset: at.offset + consumedBytes(window, size),
    line: at.line + size,
  };
  const written = spec.singleton === "reset" ? checkedOneRow(runs) : runs;
  const writes = written.flatMap((part) => {
    const inserted = sql`changes()`;
    const counts: Array<[string, SQL]> = [[spec.name, inserted]];
    if (part.missingTopic) counts.push([missingTopicTally(spec.name), inserted]);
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
  const taken = runs.flatMap((part) => part.records);

  return steppedUnit(db, run, { cursor: JSON.stringify(next) }, [
    ...writes,
    ...(await parkPages(db, spec, taken)),
  ]);
}
