import { eq } from "drizzle-orm";
import type { SQLWrapper } from "drizzle-orm";

import { EXPORT_SLICE_DEADLINE_MS } from "../../../core/contract/export-contract.ts";
import type { ExportFailure } from "../../../core/contract/export-contract.ts";
import { copyRemoving, endedExport } from "../../../core/export-runs/export-state.ts";
import type { ClaimOf, JobOutcome, JobPorts } from "../../../core/jobs/job-outcome.ts";
import { openingRunJob } from "../../../core/jobs/job-rows.ts";
import { defineJob } from "../../../core/jobs/job-spec.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { bestEffort, report } from "../../../core/kernel/failure-log.ts";
import { exportRuns } from "../../../core/schema/schema.ts";
import type { ExportRow } from "../../../core/schema/schema.ts";
import { uploadCopy } from "./copy-upload.ts";
import { isCopy, runOf } from "./daily-copy-rules.ts";
import { atParts, checkpoint, sliceHolds } from "./export-checkpoint.ts";
import { refusing } from "./export-refusal.ts";
import { buildSlice } from "./export-slice.ts";
import type { BuiltSlice } from "./export-slice.ts";
import { generationOf, packedSlice } from "./export-zip.ts";

export function openingExportJob(db: Database, scope: Readonly<SQLWrapper>) {
  return openingRunJob(db, "export", scope);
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
    continuation:
      slice.finished && !isCopy(run) ? [] : [openingExportJob(db, eq(exportRuns.id, run.id))],
    precondition: {
      holds: sliceHolds(db, run, slice.quietAfter),
      rebuild: async () => {
        await files.delete(written);

        return { writes: [], continuation: [openingExportJob(db, atParts(run))] };
      },
    },
  };
}

async function attemptSlice(
  ports: JobPorts,
  run: Readonly<ExportRow>,
  job: ClaimOf<"export">,
): Promise<JobOutcome> {
  const { db } = ports;
  const started = performance.now();
  const built = await refusing(run.id, () => buildSlice(ports, run));

  if (built === "record-refused" || built === "library-busy") {
    return { writes: [failure(db, run.id, built)] };
  }

  const generation = generationOf(job);
  const slice = {
    ...built,
    tally: { ...built.tally, generations: [...built.tally.generations, generation] },
  };
  return committed(ports, generation, { run, slice, started });
}

async function attemptExport(ports: JobPorts, job: ClaimOf<"export">): Promise<JobOutcome> {
  const { db, config } = ports;
  const [found] = await runOf(ports, job.exportId);

  if (found === undefined) return { writes: [] };

  const { run, copyIsCurrent } = found;

  if (isCopy(run)) {
    if (config.dailyCopy.kind === "none" || copyIsCurrent !== 1) {
      return { writes: [failure(db, run.id, "replaced")] };
    }

    if (run.state === "ready") return uploadCopy(ports, config.dailyCopy, run);
  }

  return run.state === "running" ? attemptSlice(ports, run, job) : { writes: [] };
}

export const exportHandler = defineJob("export", {
  deadlineMs: EXPORT_SLICE_DEADLINE_MS,
  attempt: attemptExport,
  exhausted: (db, { exportId }) => [failure(db, exportId, "gave-up")],
  afterClosed: async ({ db }, { exportId }, closed) => {
    if (closed) return;

    await bestEffort({ event: "daily-copy-not-marked", fields: { exportId } }, () =>
      copyRemoving(db, exportId),
    );
  },
});
