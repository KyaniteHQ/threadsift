import { sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";

import type { WeeklyTask } from "../../../core/contract/proposal-contract.ts";
import { WEEK_MS } from "../../../core/contract/time-units.ts";
import { claimingRun } from "../../../core/jobs/scheduled-run.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { providerSet } from "../../../core/kernel/provider-saved.ts";
import { holdsNoRestore } from "../../../core/library-hold/restore-hold.ts";
import { digests, scheduledRuns } from "../../../core/schema/schema.ts";

export function claimingWeek(db: Database, now: number, task: WeeklyTask) {
  return claimingRun(
    db,
    task,
    now,
    WEEK_MS,
    sql`${providerSet()} and exists (select 1 from ${digests}) and ${holdsNoRestore(db)}`,
  );
}

export function claimedAt(task: WeeklyTask, now: number): SQL {
  return sql`exists (select 1 from ${scheduledRuns} where ${scheduledRuns.task} = ${task} and ${scheduledRuns.lastRunAt} = ${now})`;
}
