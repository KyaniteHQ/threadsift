import { and, eq, exists, sql } from "drizzle-orm";

import { tallyOf } from "../../../core/contract/export-contract.ts";
import type { ReplacedTally } from "../../../core/contract/export-contract.ts";
import { rowById } from "../../../core/kernel/database.ts";
import type { Database } from "../../../core/kernel/database.ts";
import type { JobWrites } from "../../../core/kernel/job-outcome.ts";
import { unownedRun } from "../../../core/kernel/job-rows.ts";
import { exportRuns } from "../../../core/kernel/schema.ts";
import type { ExportRow } from "../../../core/kernel/schema.ts";
import type { BuiltSlice } from "./export-slice.ts";
import { missedIds, stampsHold } from "./export-stamp.ts";
import type { Published } from "./export-stamp.ts";
import type { PackedSlice } from "./export-zip.ts";

export function runOf(db: Database, address: string): Promise<ExportRow | null> {
  return unownedRun("export", address, (id) => rowById(db, exportRuns, id));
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

export function sliceHolds(db: Database, run: Readonly<ExportRow>, published: Published) {
  const held = exists(
    db
      .select({ one: sql`1` })
      .from(exportRuns)
      .where(atParts(run)),
  );

  return published.length === 0 ? held : (and(held, stampsHold(published)) ?? held);
}

function charged(
  misses: ReplacedTally["misses"],
  missed: ReadonlyArray<number>,
): ReplacedTally["misses"] {
  const counted = misses.map(
    ([id, count]) => [id, missed.includes(id) ? count + 1 : count] as const,
  );
  const added = missed.filter((id) => !misses.some(([held]) => held === id));

  return [...counted, ...added.map((id) => [id, 1] as const)];
}

export async function guardMissWrites(
  db: Database,
  run: Readonly<ExportRow>,
  published: Published,
): Promise<JobWrites> {
  if (published.length === 0) return [];

  const [[held], missed] = await Promise.all([
    db.select({ id: exportRuns.id }).from(exportRuns).where(atParts(run)),
    missedIds(db, published),
  ]);

  if (held === undefined) return [];

  const misses = charged(tallyOf(run).replaced.misses, missed);

  return [
    db
      .update(exportRuns)
      .set({
        tally: sql`json_set(${exportRuns.tally}, '$.replaced.misses', json(${JSON.stringify(misses)}))`,
        updatedAt: Date.now(),
      })
      .where(atParts(run)),
  ];
}

export function checkpoint(
  db: Database,
  run: Readonly<ExportRow>,
  slice: Readonly<BuiltSlice>,
  packed: Readonly<PackedSlice>,
) {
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

  return db
    .update(exportRuns)
    .set(
      packed.tailBytes === null
        ? progress
        : { ...progress, state: "ready", finishedAt: now, tailBytes: packed.tailBytes },
    )
    .where(and(eq(exportRuns.id, run.id), eq(exportRuns.state, "running")));
}
