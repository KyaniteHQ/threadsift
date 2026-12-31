import { and, desc, sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";

import { DAY_MS, MINUTE_MS } from "../contract/time-units.ts";
import { openingItemJob } from "../jobs/job-rows.ts";
import { TIDY_TASK, claimingRun, lastRunOf } from "../jobs/scheduled-run.ts";
import type { Database } from "../kernel/database.ts";
import { holdsNoRow } from "../kernel/guards.ts";
import { providerSet } from "../kernel/provider-saved.ts";
import { jobOpen } from "../schema/job-tables.ts";
import { digests, items, jobs } from "../schema/schema.ts";
import { owedAgain } from "./sorting-again.ts";

const NEW_DIGESTS_MIN = 5;

const DIGESTS_MIN = 10;

const QUIET_MS = 10 * MINUTE_MS;

function worthTidying(db: Database, now: number): SQL {
  const newest = db
    .select({ at: digests.createdAt })
    .from(digests)
    .orderBy(desc(digests.id))
    .limit(DIGESTS_MIN);

  return sql`${and(
    providerSet(),
    sql`(select count(*) = ${DIGESTS_MIN} and max(created_at) <= ${now - QUIET_MS} and (sum(created_at > coalesce(${lastRunOf(TIDY_TASK)}, 0)) >= ${NEW_DIGESTS_MIN} or ${owedAgain(db, "tidy", now)}) from ${newest})`,
    holdsNoRow(db, jobs, sql`${jobs.kind} in ('tidy', 'related_pick') and ${jobOpen()}`),
  )}`;
}

export function openingTidying(db: Database, now: number) {
  return [
    claimingRun(db, TIDY_TASK, now, DAY_MS, worthTidying(db, now)),
    openingItemJob(db, {
      kind: "tidy",
      now,
      where: sql`changes() > 0 and ${items.id} = (select ${digests.itemId} from ${digests} order by ${digests.id} desc limit 1)`,
    }),
  ] as const;
}
