import { sql } from "drizzle-orm";
import type { SQLWrapper } from "drizzle-orm";

import { hasOpenJob } from "../jobs/job-rows.ts";
import { wokenJobs } from "../jobs/job-waiting.ts";
import type { Database } from "../kernel/database.ts";
import { jobIs } from "../schema/job-tables.ts";
import { jobs } from "../schema/schema.ts";
import { holdsSupplied } from "./supplied-digest.ts";

const CALLER_DIGEST_PENDING = sql`${jobs.kind} = 'digest' and ${jobs.waitReason} is null and ${holdsSupplied(jobs.itemId)}`;

export const CALLER_DIGEST_READY = sql`${CALLER_DIGEST_PENDING} and not exists ${hasOpenJob("fetch", jobs.itemId)}`;

export function wokenCallerDigests(
  db: Database,
  { itemId, now }: Readonly<{ itemId: number | Readonly<SQLWrapper>; now: number }>,
) {
  return wokenJobs(
    db,
    now,
    jobIs("queued"),
    sql`${jobs.itemId} = ${itemId}`,
    sql`${jobs.nextAttemptAt} > ${now}`,
    CALLER_DIGEST_PENDING,
  );
}
