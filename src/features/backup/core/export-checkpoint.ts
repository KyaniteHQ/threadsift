import { and, eq, exists, gt, notExists, sql } from "drizzle-orm";

import { exportAdvanced } from "../../../core/export-runs/export-state.ts";
import type { JobWrites } from "../../../core/jobs/job-outcome.ts";
import { rowById } from "../../../core/kernel/database.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { exportRuns, libraryChanges } from "../../../core/schema/schema.ts";
import type { ExportRow } from "../../../core/schema/schema.ts";
import type { BuiltSlice } from "./export-slice.ts";
import type { PackedSlice } from "./export-zip.ts";
import { clearedLibraryChanges } from "./library-changes.ts";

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
  const { entries, dataBytes, dirBytes, tailBytes } = packed;
  const { stream, cursor } = slice;
  const tally = JSON.stringify(slice.tally);
  const progress = { stream, cursor, entries, dataBytes, dirBytes, parts: run.parts + 1, tally };
  const saved = exportAdvanced(db, run.id, progress, tailBytes);

  return tailBytes === null ? [saved] : [saved, clearedLibraryChanges(db)];
}
