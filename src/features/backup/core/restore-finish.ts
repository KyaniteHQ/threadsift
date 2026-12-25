import { eq, sql } from "drizzle-orm";

import { supersededTasks } from "../../../core/ai-tasks/ai-task-rows.ts";
import { QUEUED_DIGESTS } from "../../../core/contract/restore-contract.ts";
import { requeuingDigests } from "../../../core/digest-state/digest-sweep.ts";
import type { JobOutcome, JobPorts, JobWrites } from "../../../core/jobs/job-outcome.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { sequence, statementsOf, written } from "../../../core/library-hold/change.ts";
import { libraryRenamed } from "../../../core/library-hold/library-identity.ts";
import { restoreRuns } from "../../../core/schema/schema.ts";
import type { RestoreRow } from "../../../core/schema/schema.ts";
import { restoredWiki } from "../../wiki/core/wiki-restored.ts";
import { resetCheckProgress } from "../../x/core/x-check.ts";
import { jobKeyWrites, sequenceWrites } from "./restore-sequences.ts";
import type { Release } from "./restore-source.ts";
import { endedUnit, tallied } from "./restore-unit.ts";

function requeuedDigests(db: Database, run: Readonly<Pick<RestoreRow, "id">>): JobWrites {
  return [
    requeuingDigests(db),
    db
      .update(restoreRuns)
      .set({ restored: tallied("restored", [[QUEUED_DIGESTS, sql`changes()`]]) })
      .where(eq(restoreRuns.id, run.id)),
  ];
}

export function finishUnit(
  ports: JobPorts,
  run: Readonly<RestoreRow>,
  { manifest }: Readonly<Release>,
  singletons: JobWrites,
): JobOutcome {
  const { db } = ports;

  const after = statementsOf(
    sequence({
      numbering: written([...sequenceWrites(db, manifest), ...jobKeyWrites(db, run.id)]),
      settings: written(singletons),
      oldTasks: written([supersededTasks(db, sql`true`)]),
      identity: written([libraryRenamed(db), resetCheckProgress(db)]),
      digests: written(requeuedDigests(db, run)),
      wiki: written(restoredWiki(db)),
    }),
  );

  return endedUnit(
    db,
    run,
    { state: "done", finishedAt: Date.now(), updatedAt: Date.now() },
    after,
  );
}
