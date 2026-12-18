import { and, eq, exists, gt, notExists, sql } from "drizzle-orm";

import { rowById } from "../../../core/kernel/database.ts";
import type { Database } from "../../../core/kernel/database.ts";
import type { JobWrites } from "../../../core/kernel/job-outcome.ts";
import { clearedLibraryChanges } from "../../../core/kernel/library-changes.ts";
import { exportRuns, libraryChanges } from "../../../core/kernel/schema.ts";
import type { ExportRow } from "../../../core/kernel/schema.ts";
import type { BuiltSlice } from "./export-slice.ts";
import type { PackedSlice } from "./export-zip.ts";

export function runOf(db: Database, exportId: number): Promise<ExportRow | null> {
  return rowById(db, exportRuns, exportId);
}

export function atParts(run: Readonly<ExportRow>) {
  return (
    and(
      eq(exportRuns.id, run.id),
      eq(exportRuns.state, "running"),
      eq(exportRuns.parts, run.parts),
    ) ?? eq(exportRuns.id, run.id)
  );
}

export function sliceHolds(db: Database, run: Readonly<ExportRow>, quietAfter: number | null) {
  const held = exists(
    db
      .select({ one: sql`1` })
      .from(exportRuns)
      .where(atParts(run)),
  );

  if (quietAfter === null) return held;

  const quiet = notExists(
    db
      .select({ one: sql`1` })
      .from(libraryChanges)
      .where(gt(libraryChanges.seq, quietAfter)),
  );

  return and(held, quiet) ?? held;
}

export function checkpoint(
  db: Database,
  run: Readonly<ExportRow>,
  slice: Readonly<BuiltSlice>,
  packed: Readonly<PackedSlice>,
): JobWrites {
  const now = Date.now();

  const progress = {
    stream: slice.stream,
    cursor: slice.cursor,
    entries: packed.entries,
    dataBytes: packed.dataBytes,
    dirBytes: packed.dirBytes,
    parts: run.parts + 1,
    tally: JSON.stringify(slice.tally),
    updatedAt: now,
  };

  const saved = db
    .update(exportRuns)
    .set(
      packed.tailBytes === null
        ? progress
        : { ...progress, state: "ready", finishedAt: now, tailBytes: packed.tailBytes },
    )
    .where(and(eq(exportRuns.id, run.id), eq(exportRuns.state, "running")));

  return packed.tailBytes === null ? [saved] : [saved, clearedLibraryChanges(db)];
}
