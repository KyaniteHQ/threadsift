import { sql } from "drizzle-orm";

import { supersededTasks } from "../../../core/ai-tasks/ai-task-lifecycle.ts";
import { QUEUED_DIGESTS } from "../../../core/contract/restore-contract.ts";
import { requeuingDigests } from "../../../core/digest-state/digest-sweep.ts";
import type { JobOutcome, JobPorts, JobWrites } from "../../../core/jobs/job-outcome.ts";
import { TIDY_TASK, claimingRun } from "../../../core/jobs/scheduled-run.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { sequence, statementsOf, written } from "../../../core/library-hold/change.ts";
import { libraryRenamed } from "../../../core/library-hold/library-identity.ts";
import type { RestoreRow } from "../../../core/schema/schema.ts";
import { restoredReads } from "../../item/core/fetch-result.ts";
import { resetCheckProgress } from "../../x/core/x-check.ts";
import { restoreTallied, tallied } from "./restore-lifecycle.ts";
import { jobKeyWrites, sequenceWrites } from "./restore-sequences.ts";
import type { Release } from "./restore-source.ts";
import { endedUnit } from "./restore-unit.ts";

function requeuedDigests(db: Database, run: Readonly<Pick<RestoreRow, "id">>): JobWrites {
  return [
    requeuingDigests(db),
    restoreTallied(db, run, { restored: tallied("restored", [[QUEUED_DIGESTS, sql`changes()`]]) }),
  ];
}

export function finishUnit(
  ports: JobPorts,
  run: Readonly<RestoreRow>,
  { manifest }: Readonly<Release>,
): JobOutcome {
  const { db } = ports;

  const after = statementsOf(
    sequence({
      numbering: written([...sequenceWrites(db, manifest), ...jobKeyWrites(db, run.id)]),
      oldTasks: written([supersededTasks(db, sql`true`)]),
      identity: written([libraryRenamed(db), resetCheckProgress(db)]),
      digests: written([
        ...restoredReads(db),
        ...requeuedDigests(db, run),
        claimingRun(db, TIDY_TASK, Date.now(), 0, sql`1`),
      ]),
    }),
  );

  return endedUnit(db, run, { move: "finish" }, after);
}
