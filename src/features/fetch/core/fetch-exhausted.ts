import { sql } from "drizzle-orm";

import { isStoredPage, parkFetch } from "../../../core/kernel/captured-page.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { closeMatchingJobs } from "../../../core/kernel/job-close.ts";
import type { ClaimedJob, JobWrites } from "../../../core/kernel/job-outcome.ts";
import { items, jobs } from "../../../core/kernel/schema.ts";
import { failedFetch } from "../../item/core/settle.ts";
import { botFailureNote } from "../../x/core/x-intake-state.ts";

export function exhaustedFetch(db: Database, job: Readonly<ClaimedJob>): JobWrites {
  const { page } = job;

  if (page === null || !isStoredPage(page)) {
    return [failedFetch(db, job.itemId, "gave-up", botFailureNote(job.id))];
  }

  return [
    failedFetch(db, job.itemId, "gave-up", botFailureNote(job.id), items.pendingDigest),
    parkFetch(db, { itemId: job.itemId, address: job.address, page }),
    ...closeMatchingJobs(db, sql`${jobs.itemId} = ${job.itemId} and ${jobs.kind} = 'digest'`),
  ];
}
