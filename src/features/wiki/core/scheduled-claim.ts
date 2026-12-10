import { sql } from "drizzle-orm";
import type { SQL, SQLWrapper } from "drizzle-orm";

import type { WeeklyTask } from "../../../core/contract/proposal-contract.ts";
import { WEEK_MS } from "../../../core/contract/time-units.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { providerSet } from "../../../core/kernel/provider-saved.ts";
import { holdsNoRestore } from "../../../core/kernel/restore-hold.ts";
import { digests, scheduledRuns } from "../../../core/kernel/schema.ts";

export const NEWEST_DIGESTED_ITEM = sql`(select max(${digests.itemId}) from ${digests})`;

export function claimingRun(
  db: Database,
  task: string,
  now: number,
  spacingMs: number,
  when: Readonly<SQLWrapper>,
) {
  return db
    .insert(scheduledRuns)
    .select(
      db
        .select({
          task: sql<string>`${task}`.as("task"),
          lastRunAt: sql<number>`${now}`.as("last_run_at"),
        })
        .from(sql`(select 1) as one`)
        .where(sql`${when}`),
    )
    .onConflictDoUpdate({
      target: scheduledRuns.task,
      set: { lastRunAt: now },
      setWhere: sql`${scheduledRuns.lastRunAt} <= ${now - spacingMs} or ${scheduledRuns.lastRunAt} > ${now + spacingMs}`,
    })
    .returning({ task: scheduledRuns.task });
}

export function claimingWeek(db: Database, now: number, task: WeeklyTask) {
  return claimingRun(
    db,
    task,
    now,
    WEEK_MS,
    sql`${providerSet()} and ${NEWEST_DIGESTED_ITEM} is not null and ${holdsNoRestore(db)}`,
  );
}

export function claimedAt(task: WeeklyTask, now: number): SQL {
  return sql`exists (select 1 from ${scheduledRuns} where ${scheduledRuns.task} = ${task} and ${scheduledRuns.lastRunAt} = ${now})`;
}
