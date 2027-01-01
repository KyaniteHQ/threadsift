import { eq, sql } from "drizzle-orm";
import type { SQL, SQLWrapper } from "drizzle-orm";

import type { DismissNotice } from "../contract/notice-contract.ts";
import type { Database } from "../kernel/database.ts";
import { longAgo } from "../kernel/sql-expressions.ts";
import { scheduledRuns } from "../schema/schema.ts";

export const SWEEP_TASK = "sweep";

export const OWED_X_TASK = "owed-x";

export const OWED_DIGEST_TASK = "owed-digest";

export const TIDY_TASK = "tidy";

export const SORTING_AGAIN_TASK = "sorting-again";

export const SEEN = "seen/";

export const seen = (notice: DismissNotice["notice"]) => `${SEEN}${notice}`;

export function lastRunOf(task: Readonly<SQLWrapper> | string): SQL {
  return sql`(select ${scheduledRuns.lastRunAt} from ${scheduledRuns} where ${eq(scheduledRuns.task, task)})`;
}

function runAt(
  db: Database,
  task: Readonly<SQLWrapper> | string,
  at: Readonly<SQLWrapper> | number,
  when: Readonly<SQLWrapper>,
) {
  return db.insert(scheduledRuns).select(
    db
      .select({
        task: sql<string>`${task}`.as("task"),
        lastRunAt: sql<number>`${at}`.as("last_run_at"),
      })
      .from(sql`(select 1) as one`)
      .where(sql`${when}`),
  );
}

export function claimingRun(
  db: Database,
  task: string,
  now: number,
  spacingMs: number,
  when: Readonly<SQLWrapper>,
) {
  return runAt(db, task, now, when)
    .onConflictDoUpdate({
      target: scheduledRuns.task,
      set: { lastRunAt: now },
      setWhere: longAgo(scheduledRuns.lastRunAt, spacingMs, now),
    })
    .returning({ task: scheduledRuns.task });
}

export function notedRun(
  db: Database,
  task: Readonly<SQLWrapper> | string,
  at: Readonly<SQLWrapper> | number,
  when: Readonly<SQLWrapper> = sql`true`,
) {
  return runAt(db, task, at, when).onConflictDoUpdate({
    target: scheduledRuns.task,
    set: { lastRunAt: sql`excluded.last_run_at` },
  });
}

export function firstRun(db: Database, task: string, at: number, when: Readonly<SQLWrapper>) {
  return runAt(db, task, at, when).onConflictDoNothing();
}

export function runsNamed(prefix: string): SQL {
  return sql`${scheduledRuns.task} between ${prefix} and ${`${prefix}~`}`;
}

export function endedRuns(db: Database, which: Readonly<SQLWrapper>) {
  return db.delete(scheduledRuns).where(sql`${which}`);
}

export function owedReadsDue(db: Database, task: typeof OWED_DIGEST_TASK | typeof OWED_X_TASK) {
  return endedRuns(db, eq(scheduledRuns.task, task));
}
