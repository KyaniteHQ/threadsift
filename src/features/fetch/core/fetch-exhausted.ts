import { and, eq, sql } from "drizzle-orm";

import { holdsCapturedPage } from "../../../core/kernel/captured-page.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { closeMatchingJobs } from "../../../core/kernel/job-close.ts";
import type { ClaimedIntakeJob, JobWrites } from "../../../core/kernel/job-outcome.ts";
import { jobs } from "../../../core/kernel/schema.ts";
import { failedFetch } from "../../item/core/fetch-result.ts";
import { readerOf } from "./source-readers.ts";

export function exhaustedFetch(db: Database, job: Readonly<ClaimedIntakeJob>): JobWrites {
  const held = holdsCapturedPage(sql`${job.itemId}`);

  return [
    ...failedFetch(
      db,
      job.itemId,
      "gave-up",
      readerOf(job.address).gaveUpNote?.(job) ?? null,
      held,
    ),
    ...closeMatchingJobs(
      db,
      and(eq(jobs.itemId, job.itemId), eq(jobs.kind, "digest"), held) ?? sql`0`,
    ),
  ];
}
