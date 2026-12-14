import { and, eq, sql } from "drizzle-orm";
import type { SQLWrapper } from "drizzle-orm";

import { EXPORT_SLICE_DEADLINE_MS } from "../../../core/contract/export-contract.ts";
import type { ExportFailure } from "../../../core/contract/export-contract.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { report } from "../../../core/kernel/failure-log.ts";
import type { ClaimedExport, JobOutcome, JobPorts } from "../../../core/kernel/job-outcome.ts";
import { openingUnowned } from "../../../core/kernel/job-rows.ts";
import { defineUnownedJob } from "../../../core/kernel/job-spec.ts";
import { exportRuns } from "../../../core/kernel/schema.ts";
import type { ExportRow } from "../../../core/kernel/schema.ts";
import { atParts, checkpoint, guardMissWrites, runOf, sliceHolds } from "./export-checkpoint.ts";
import { refusing, tallyRefused } from "./export-refusal.ts";
import { buildSlice } from "./export-slice.ts";
import type { BuiltSlice } from "./export-slice.ts";
import { generationOf, packedSlice } from "./export-zip.ts";

export function openingExportJob(db: Database, scope: Readonly<SQLWrapper>) {
  return openingUnowned(db, "export", exportRuns, scope);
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

async function committed(
  ports: JobPorts,
  job: Readonly<ClaimedExport>,
  { run, slice, started }: Readonly<{ run: ExportRow; slice: BuiltSlice; started: number }>,
): Promise<JobOutcome> {
  const { db, files } = ports;
  const packed = packedSlice(run, slice, generationOf(job));
  const objects = [...packed.objects, ...slice.objects];

  await Promise.all(objects.map(({ key, bytes }) => files.put(key, bytes)));

  report("export-slice", {
    exportId: run.id,
    slice: run.parts + 1,
    entries: slice.files.length,
    bytes: packed.dataBytes - run.dataBytes,
    ms: Math.round(performance.now() - started),
  });

  const written = objects.map(({ key }) => key);

  return {
    writes: [checkpoint(db, run, slice, packed)],
    files: { written, superseded: slice.superseded },
    continuation: slice.finished ? [] : [openingExportJob(db, eq(exportRuns.id, run.id))],
    precondition: {
      holds: sliceHolds(db, run, slice.published),
      rebuild: async () => {
        await files.delete(written);
        const writes = await guardMissWrites(db, run, slice.published);

        return writes.length === 0
          ? { writes }
          : { writes, continuation: [openingExportJob(db, atParts(run))] };
      },
    },
  };
}

async function attemptSlice(ports: JobPorts, job: Readonly<ClaimedExport>): Promise<JobOutcome> {
  const { db } = ports;
  const run = await runOf(db, job.address);

  if (run?.state !== "running") return { writes: [] };

  const started = performance.now();
  const built = await refusing(run.id, () =>
    buildSlice(ports, run, { job: job.id, attempt: job.attempts }),
  );

  if (built === "record-refused" || built === "replacement-refused") {
    return { writes: [failure(db, run.id, built)] };
  }

  if (built === null) return { writes: [failure(db, run.id, "list-changed")] };

  const slice = {
    ...built,
    tally: { ...built.tally, generations: [...built.tally.generations, generationOf(job)] },
  };
  const refused = tallyRefused(run.id, slice.tally);

  if (refused !== null) return { writes: [failure(db, run.id, refused)] };

  return committed(ports, job, { run, slice, started });
}

export const exportHandler = defineUnownedJob("export", {
  deadlineMs: EXPORT_SLICE_DEADLINE_MS,
  attempt: attemptSlice,
  exhausted: (db, exportId) => [failure(db, exportId, "gave-up")],
});
