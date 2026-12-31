import { and, desc, eq, sql } from "drizzle-orm";
import type { SQL, SQLWrapper } from "drizzle-orm";

import { DAY_MS, HOUR_MS } from "../contract/time-units.ts";
import { GAVE_UP, openingItemJob } from "../jobs/job-rows.ts";
import { SORTING_AGAIN_TASK, claimingRun } from "../jobs/scheduled-run.ts";
import type { Database } from "../kernel/database.ts";
import { providerSet } from "../kernel/provider-saved.ts";
import { inArray } from "../kernel/sql-expressions.ts";
import { items, jobs } from "../schema/schema.ts";

const FAILED_IN_A_ROW_MAX = 3;

const PICKS_IN_ONE_GO = 20;

export function owedAgain(
  db: Database,
  kind: "related_pick" | "tidy",
  now: number,
  itemId?: Readonly<SQLWrapper>,
): SQL {
  const newest = (limit: number) =>
    db
      .select({
        gaveUp: sql<number>`${GAVE_UP}`.as("gave_up"),
        rested: sql<number>`${jobs.nextAttemptAt} <= ${now - DAY_MS}`.as("rested"),
      })
      .from(jobs)
      .where(and(eq(jobs.kind, kind), itemId === undefined ? undefined : eq(jobs.itemId, itemId)))
      .orderBy(desc(jobs.id))
      .limit(limit);

  return sql`((select gave_up and rested from ${newest(1)}) and (select sum(gave_up) from ${newest(FAILED_IN_A_ROW_MAX)}) < ${FAILED_IN_A_ROW_MAX})`;
}

export function lookingForSortingAgain(db: Database, now: number) {
  return claimingRun(db, SORTING_AGAIN_TASK, now, HOUR_MS, providerSet());
}

export function openingPicksAgain(db: Database, now: number) {
  const owed = db
    .select({ id: items.id })
    .from(items)
    .where(
      and(
        inArray(
          items.id,
          db
            .select({ id: jobs.itemId })
            .from(jobs)
            .where(and(eq(jobs.kind, "related_pick"), GAVE_UP)),
        ),
        owedAgain(db, "related_pick", now, items.id),
      ),
    )
    .limit(PICKS_IN_ONE_GO);

  return openingItemJob(db, { kind: "related_pick", now, where: inArray(items.id, owed) });
}
