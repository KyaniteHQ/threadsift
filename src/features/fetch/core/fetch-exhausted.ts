import { and, eq, sql } from "drizzle-orm";

import { holdsCapturedPage } from "../../../core/kernel/captured-page.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { closeMatchingJobs } from "../../../core/kernel/job-close.ts";
import type { ClaimedIntakeJob, JobWrites } from "../../../core/kernel/job-outcome.ts";
import { items, jobs } from "../../../core/kernel/schema.ts";
import { failedFetch } from "../../item/core/settle.ts";
import { botFailureNote } from "../../x/core/x-intake-state.ts";

export function exhaustedFetch(db: Database, job: Readonly<ClaimedIntakeJob>): JobWrites {
  const held = holdsCapturedPage(sql`${job.itemId}`);

  return [
    failedFetch(
      db,
      job.itemId,
      "gave-up",
      botFailureNote(job.id),
      sql<string | null>`case when ${held} then ${items.pendingDigest} end`,
    ),
    ...closeMatchingJobs(
      db,
      and(eq(jobs.itemId, job.itemId), eq(jobs.kind, "digest"), held) ?? sql`0`,
    ),
  ];
}
