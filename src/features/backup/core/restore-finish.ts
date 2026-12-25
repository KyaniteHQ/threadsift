import { eq, sql } from "drizzle-orm";

import { supersededTasks } from "../../../core/ai-tasks/ai-task-rows.ts";
import { QUEUED_DIGESTS } from "../../../core/contract/restore-contract.ts";
import { requeuingDigests } from "../../../core/digest-state/digest-sweep.ts";
import type { JobOutcome, JobPorts, JobWrites } from "../../../core/jobs/job-outcome.ts";
import {
  NEW_DATABASE_IDENTITY,
  databaseIdentity,
  restoreRuns,
} from "../../../core/schema/schema.ts";
import type { RestoreRow } from "../../../core/schema/schema.ts";
import { restoredWiki } from "../../wiki/core/wiki-restored.ts";
import { resetCheckProgress } from "../../x/core/x-check.ts";
import { jobKeyWrites, sequenceWrites } from "./restore-sequences.ts";
import type { Release } from "./restore-source.ts";
import { endedUnit, tallied } from "./restore-unit.ts";

export function finishUnit(
  ports: JobPorts,
  run: Readonly<RestoreRow>,
  { manifest }: Readonly<Release>,
  singletons: JobWrites,
): JobOutcome {
  const { db } = ports;

  const after = [
    ...sequenceWrites(db, manifest),
    ...jobKeyWrites(db, run.id),
    ...singletons,
    supersededTasks(db, sql`true`),
    db.update(databaseIdentity).set({ value: NEW_DATABASE_IDENTITY, noOlderOn: null }),
    resetCheckProgress(db),
    requeuingDigests(db),
    db
      .update(restoreRuns)
      .set({ restored: tallied("restored", [[QUEUED_DIGESTS, sql`changes()`]]) })
      .where(eq(restoreRuns.id, run.id)),
    ...restoredWiki(db),
  ];

  return endedUnit(
    db,
    run,
    { state: "done", finishedAt: Date.now(), updatedAt: Date.now() },
    after,
  );
}
