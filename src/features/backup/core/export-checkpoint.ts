import { and, eq, exists, gt, notExists, sql } from "drizzle-orm";

import type { ExportTally } from "../../../core/contract/export-contract.ts";
import { exportAdvanced } from "../../../core/export-runs/export-state.ts";
import type { JobWrites } from "../../../core/jobs/job-outcome.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { exportRuns, items, libraryChanges, waitingLinks } from "../../../core/schema/schema.ts";
import type { ExportRow } from "../../../core/schema/schema.ts";
import { isCopy } from "./daily-copy-rules.ts";
import type { BuiltSlice } from "./export-slice.ts";
import type { PackedSlice } from "./export-zip.ts";
import { clearedLibraryChanges } from "./library-changes.ts";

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

function withPiece(
  { tally }: Readonly<BuiltSlice>,
  run: Readonly<ExportRow>,
  { dataBytes, dirBytes }: Readonly<PackedSlice>,
): ExportTally {
  if (tally.pieces.length !== run.parts) return tally;

  const piece = { data: dataBytes - run.dataBytes, directory: dirBytes - run.dirBytes };

  return { ...tally, pieces: [...tally.pieces, piece] };
}

function withHeld(tally: string) {
  return sql`json_set(${tally}, '$.held', json_object('items', (select count(*) from ${items}), 'waitingLinks', (select count(*) from ${waitingLinks})))`;
}

export function checkpoint(
  db: Database,
  run: Readonly<ExportRow>,
  slice: Readonly<BuiltSlice>,
  packed: Readonly<PackedSlice>,
): JobWrites {
  const { entries, dataBytes, dirBytes, tailBytes } = packed;
  const { stream, cursor } = slice;
  const written = JSON.stringify(withPiece(slice, run, packed));
  const tally = tailBytes !== null && isCopy(run) ? withHeld(written) : written;
  const progress = { stream, cursor, entries, dataBytes, dirBytes, parts: run.parts + 1, tally };
  const saved = exportAdvanced(db, run.id, progress, tailBytes);

  return tailBytes === null ? [saved] : [saved, clearedLibraryChanges(db)];
}
