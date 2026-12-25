import { sql } from "drizzle-orm";
import type { SQLWrapper } from "drizzle-orm";

import type { Database } from "../kernel/database.ts";
import { scheduledRuns } from "../schema/schema.ts";

export const SWEEP_TASK = "sweep";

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

export function endedRuns(db: Database, which: Readonly<SQLWrapper>) {
  return db.delete(scheduledRuns).where(sql`${which}`);
}
