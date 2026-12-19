import { and, eq, sql } from "drizzle-orm";
import type { SQLWrapper } from "drizzle-orm";

import { EXPORT_SLICE_DEADLINE_MS } from "../../../core/contract/export-contract.ts";
import type { ExportFailure } from "../../../core/contract/export-contract.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { report } from "../../../core/kernel/failure-log.ts";
import type { ClaimOf, JobOutcome, JobPorts } from "../../../core/kernel/job-outcome.ts";
import { openingRunJob } from "../../../core/kernel/job-rows.ts";
import { defineJob } from "../../../core/kernel/job-spec.ts";
import { exportRuns } from "../../../core/kernel/schema.ts";
import type { ExportRow } from "../../../core/kernel/schema.ts";
import { atParts, checkpoint, runOf, sliceHolds } from "./export-checkpoint.ts";
import { refusing } from "./export-refusal.ts";
import { buildSlice } from "./export-slice.ts";
import type { BuiltSlice } from "./export-slice.ts";
import { generationOf, packedSlice } from "./export-zip.ts";

export function openingExportJob(db: Database, scope: Readonly<SQLWrapper>) {
  return openingRunJob(db, "export", scope);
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
  generation: number,
  { run, slice, started }: Readonly<{ run: ExportRow; slice: BuiltSlice; started: number }>,
): Promise<JobOutcome> {
  const { db, files } = ports;
  const packed = packedSlice(run, slice, generation);

  await Promise.all(packed.objects.map(({ key, bytes }) => files.put(key, bytes)));

  report("export-slice", {
    exportId: run.id,
    slice: run.parts + 1,
    entries: slice.files.length,
    bytes: packed.dataBytes - run.dataBytes,
    ms: Math.round(performance.now() - started),
  });

  const written = packed.objects.map(({ key }) => key);

  return {
    writes: checkpoint(db, run, slice, packed),
    files: { written, superseded: [] },
    continuation: slice.finished ? [] : [openingExportJob(db, eq(exportRuns.id, run.id))],
    precondition: {
      holds: sliceHolds(db, run, slice.quietAfter),
      rebuild: async () => {
        await files.delete(written);

        return { writes: [], continuation: [openingExportJob(db, atParts(run))] };
      },
    },
  };
}

async function attemptSlice(ports: JobPorts, job: ClaimOf<"export">): Promise<JobOutcome> {
  const { db } = ports;
  const run = await runOf(db, job.exportId);

  if (run?.state !== "running") return { writes: [] };

  const started = performance.now();
  const built = await refusing(run.id, () => buildSlice(ports, run));

  if (built === "record-refused" || built === "library-busy") {
    return { writes: [failure(db, run.id, built)] };
  }

  if (built === null) return { writes: [failure(db, run.id, "list-changed")] };

  const generation = generationOf(job);
  const slice = {
    ...built,
    tally: { ...built.tally, generations: [...built.tally.generations, generation] },
  };
  return committed(ports, generation, { run, slice, started });
}

export const exportHandler = defineJob("export", {
  deadlineMs: EXPORT_SLICE_DEADLINE_MS,
  attempt: attemptSlice,
  exhausted: (db, { exportId }) => [failure(db, exportId, "gave-up")],
});
