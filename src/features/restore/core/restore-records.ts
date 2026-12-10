import { type SQL, eq, sql } from "drizzle-orm";

import {
  type Cursor,
  CursorSchema,
  RESTORE_BIND_BYTES,
  RESTORE_LINE_BYTES,
  RESTORE_UNIT_BYTES,
  RESTORE_UNIT_LINES,
  entering,
  missingTopicTally,
} from "../../../core/contract/restore-contract.ts";
import type { JobOutcome, JobPorts } from "../../../core/kernel/job-outcome.ts";
import { type RestoreRow, restoreRuns } from "../../../core/kernel/schema.ts";
import { type ZipEntry, type ZipSource, bytesAt, entrySpan } from "../../export/core/zip-read.ts";
import { type Lines, rowsOf, completeLines, consumedBytes } from "./restore-lines.ts";
import { postTextRows } from "./restore-post-text.ts";
import { RESTORE_ORDER } from "./restore-registry.ts";
import { insertRows, knownTable, rowRuns } from "./restore-rows.ts";
import type { Release } from "./restore-source.ts";
import { steppedUnit, tallied } from "./restore-unit.ts";

interface Opened {
  readonly file: number;
  readonly entry: NonNullable<Cursor["entry"]>;
  readonly offset: number;
  readonly line: number;
}

interface RecordIndex {
  readonly files: readonly Readonly<{ table: string; name: string }>[];
  readonly entries: ReadonlyMap<string, ZipEntry>;
}

const INDEXES = new WeakMap<Readonly<Release>, RecordIndex>();

function indexOf(release: Readonly<Release>): RecordIndex {
  const held = INDEXES.get(release);

  if (held !== undefined) return held;

  const { directory, manifest } = release;
  const index = {
    files: RESTORE_ORDER.flatMap((table) => {
      const listed = manifest.tables[table];

      return listed === undefined || listed.rows === 0
        ? []
        : listed.files.map((file) => ({ table, name: `${directory.root}/${file}` }));
    }),
    entries: new Map(directory.entries.map((entry) => [entry.name, entry])),
  };

  INDEXES.set(release, index);

  return index;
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

  const file = entry === null ? cursor.file : cursor.file + 1;
  const index = indexOf(release);
  const listed = index.files[file];

  if (listed === undefined) return null;

  const found = index.entries.get(listed.name);

  if (found === undefined) throw new Error("A record file of the zip is missing");

  const next = {
    file,
    entry: {
      table: listed.table,
      start: (await entrySpan(source, found)).start,
      size: found.size,
    },
    offset: 0,
    line: 0,
  };

  return found.size === 0 ? opened(source, next, release) : next;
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

  if (length >= RESTORE_LINE_BYTES)
    throw new Error("A record line is longer than the format allows");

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
  const writes = runs.flatMap((part) => {
    const inserted = sql`changes()`;
    const counts: [string, SQL][] = [[spec.name, inserted]];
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
  return steppedUnit(db, run, { cursor: JSON.stringify(next) }, writes);
}
