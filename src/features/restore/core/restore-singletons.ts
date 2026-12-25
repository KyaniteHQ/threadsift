import { eq, sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";

import { RESTORE_LINE_BYTES } from "../../../core/contract/restore-contract.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { restoreRuns } from "../../../core/kernel/schema.ts";
import type { RestoreRow } from "../../../core/kernel/schema.ts";
import { bytesAt, entrySpan } from "../../archive/core/zip-read.ts";
import type { ZipSource } from "../../archive/core/zip-read.ts";
import { changeLine } from "./restore-changes.ts";
import { completeLines, rowsOf } from "./restore-lines.ts";
import type { Row } from "./restore-lines.ts";
import { firstRecordFile } from "./restore-record-entries.ts";
import { RESTORE_TABLES, tableSpec } from "./restore-registry.ts";
import type { TableSpec } from "./restore-registry.ts";
import { insertRows } from "./restore-rows.ts";
import type { Release } from "./restore-source.ts";

function assigned(column: "restored" | "dropped", name: string, value: SQL): SQL {
  const held = restoreRuns[column];

  return sql`json_set(${held}, ${sql.raw(`'$."${name}"'`)}, ${value})`;
}

const FINISHED: ReadonlyArray<TableSpec> = RESTORE_TABLES.flatMap((name) => {
  const spec = tableSpec(name);

  return spec?.singleton === "reset" ? [spec] : [];
});

interface Stream {
  readonly pass: number | null;
  readonly rows: number;
}

function lastStream({ manifest }: Readonly<Release>, name: string): Stream {
  const [last] = manifest.changes
    .filter((records) => records.table === name)
    .toSorted((left, right) => right.pass - left.pass);

  return last === undefined
    ? { pass: null, rows: manifest.tables[name]?.rows ?? 0 }
    : { pass: last.pass, rows: last.rows };
}

async function firstRecord(
  source: Readonly<ZipSource>,
  release: Readonly<Release>,
  name: string,
  pass: number | null,
): Promise<Row | null> {
  const entry = firstRecordFile(
    release,
    (file) => file.table === name && file.pass === pass && file.entry.size > 0,
  )?.entry;

  if (entry === undefined) return null;

  const { start } = await entrySpan(source, entry);
  const window = await bytesAt(source, start, Math.min(entry.size, RESTORE_LINE_BYTES + 1));
  const [line] = completeLines(window, { final: true, limit: 1, bytes: window.length }).lines;

  if (line === undefined) return null;
  if (pass === null) return rowsOf([line])[0] ?? null;

  const changed = changeLine(name, line);

  if (changed === null) throw new Error("A record line is no longer a record");

  return changed.row;
}

async function singletonWrites(
  db: Database,
  run: Readonly<RestoreRow>,
  source: Readonly<ZipSource>,
  release: Readonly<Release>,
  spec: Readonly<TableSpec>,
) {
  const { pass, rows } = lastStream(release, spec.name);
  const record = await firstRecord(source, release, spec.name, pass);

  if (record === null) return [db.delete(spec.table)];

  return [
    insertRows(db, spec, [record]),
    db
      .update(restoreRuns)
      .set({
        restored: assigned("restored", spec.name, sql`changes()`),
        dropped: assigned("dropped", spec.name, sql`${rows} - changes()`),
      })
      .where(eq(restoreRuns.id, run.id)),
  ];
}

export async function finishedSingletons(
  db: Database,
  run: Readonly<RestoreRow>,
  source: Readonly<ZipSource>,
  release: Readonly<Release>,
) {
  const writes = await Promise.all(
    FINISHED.map((spec) => singletonWrites(db, run, source, release, spec)),
  );

  return writes.flat();
}
