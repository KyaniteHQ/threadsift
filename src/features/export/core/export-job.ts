import { and, eq, exists, sql } from "drizzle-orm";
import type { SQLWrapper } from "drizzle-orm";

import { EXPORT_SLICE_DEADLINE_MS } from "../../../core/contract/export-contract.ts";
import type { ExportFailure } from "../../../core/contract/export-contract.ts";
import { rowById } from "../../../core/kernel/database.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { report } from "../../../core/kernel/failure-log.ts";
import type { ClaimedExport, JobOutcome, JobPorts } from "../../../core/kernel/job-outcome.ts";
import { openingUnowned, unownedRun } from "../../../core/kernel/job-rows.ts";
import { defineUnownedJob } from "../../../core/kernel/job-spec.ts";
import { exportRuns } from "../../../core/kernel/schema.ts";
import type { ExportRow } from "../../../core/kernel/schema.ts";
import { ExportRecordRefused } from "./export-records.ts";
import { buildSlice } from "./export-slice.ts";
import type { BuiltSlice } from "./export-slice.ts";
import { packedSlice } from "./export-zip.ts";
import type { PackedSlice } from "./export-zip.ts";

export function openingExportJob(db: Database, scope: Readonly<SQLWrapper>) {
  return openingUnowned(db, "export", exportRuns, scope);
}

function stillAt(db: Database, exportId: number, parts: number) {
  return exists(
    db
      .select({ one: sql`1` })
      .from(exportRuns)
      .where(
        and(
          eq(exportRuns.id, exportId),
          eq(exportRuns.state, "running"),
          eq(exportRuns.parts, parts),
        ),
      ),
  );
}

function checkpoint(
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

function runOf(db: Database, address: string): Promise<ExportRow | null> {
  return unownedRun("export", address, (id) => rowById(db, exportRuns, id));
}

export function endedExport(db: Database, which: Readonly<SQLWrapper>, reason: ExportFailure) {
  return db
    .update(exportRuns)
    .set({ state: "failed", failure: reason, updatedAt: Date.now() })
    .where(and(sql`${which}`, eq(exportRuns.state, "running")));
}

function failure(db: Database, exportId: number, reason: ExportFailure) {
  return endedExport(db, eq(exportRuns.id, exportId), reason);
}

async function refusingRecord<Built>(build: () => Promise<Built>): Promise<Built | "refused"> {
  try {
    return await build();
  } catch (error) {
    if (!(error instanceof ExportRecordRefused)) throw error;

    report("export-record-refused", { itemId: error.itemId, reason: error.message });

    return "refused";
  }
}

async function attemptSlice(ports: JobPorts, job: Readonly<ClaimedExport>): Promise<JobOutcome> {
  const { db, files } = ports;
  const run = await runOf(db, job.address);

  if (run?.state !== "running") return { writes: [] };

  const started = performance.now();
  const built = await refusingRecord(() => buildSlice(ports, run));

  if (built === "refused") return { writes: [failure(db, run.id, "record-refused")] };

  if (built === null) return { writes: [failure(db, run.id, "list-changed")] };

  const slice = {
    ...built,
    tally: { ...built.tally, generations: [...built.tally.generations, job.attempts] },
  };

  const packed = packedSlice(run, slice, job.attempts);

  await Promise.all(packed.objects.map(({ key, bytes }) => files.put(key, bytes)));

  report("export-slice", {
    exportId: run.id,
    slice: run.parts + 1,
    entries: slice.files.length,
    bytes: packed.dataBytes - run.dataBytes,
    ms: Math.round(performance.now() - started),
  });

  return {
    writes: [checkpoint(db, run, slice, packed)],
    files: { written: packed.objects.map(({ key }) => key), superseded: [] },
    continuation: slice.finished ? [] : [openingExportJob(db, eq(exportRuns.id, run.id))],
    precondition: {
      holds: stillAt(db, run.id, run.parts),
      rebuild: async () => {
        await files.delete(packed.objects.map(({ key }) => key));

        return { writes: [] };
      },
    },
  };
}

export const exportHandler = defineUnownedJob("export", {
  deadlineMs: EXPORT_SLICE_DEADLINE_MS,
  attempt: attemptSlice,
  exhausted: (db, exportId) => [failure(db, exportId, "gave-up")],
});
