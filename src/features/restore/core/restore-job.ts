import { and, eq } from "drizzle-orm";

import { elapsedDeadline } from "../../../core/contract/deadline.ts";
import { RESTORE_UNIT_DEADLINE_MS } from "../../../core/contract/restore-contract.ts";
import type { ClaimOf, JobOutcome, JobPorts } from "../../../core/kernel/job-outcome.ts";
import { defineJob } from "../../../core/kernel/job-spec.ts";
import { restoreRuns } from "../../../core/kernel/schema.ts";
import { phaseUnit } from "./restore-phase.ts";
import { partSource } from "./restore-source.ts";
import { restoreById, startedByOlderVersion } from "./restore-state.ts";
import { unitFence, working } from "./restore-unit.ts";

async function attemptUnit(ports: JobPorts, job: ClaimOf<"restore">): Promise<JobOutcome> {
  const deadline = elapsedDeadline(RESTORE_UNIT_DEADLINE_MS);
  const run = await restoreById(ports.db, job.restoreId);

  return run !== null && working(run) && !startedByOlderVersion(run)
    ? phaseUnit(ports, run, partSource(ports.files, run), unitFence(ports.db, run, deadline))
    : { writes: [] };
}

export const restoreHandler = defineJob("restore", {
  deadlineMs: RESTORE_UNIT_DEADLINE_MS,
  attempt: attemptUnit,
  exhausted: (db, { restoreId }) => [
    db
      .update(restoreRuns)
      .set({ state: "paused", updatedAt: Date.now() })
      .where(and(eq(restoreRuns.id, restoreId), eq(restoreRuns.state, "running"))),
    db
      .update(restoreRuns)
      .set({ state: "cancel-failed", updatedAt: Date.now() })
      .where(and(eq(restoreRuns.id, restoreId), eq(restoreRuns.state, "cancelling"))),
  ],
});
