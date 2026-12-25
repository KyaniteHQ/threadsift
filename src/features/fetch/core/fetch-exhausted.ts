import type { ClaimedIntakeJob, JobWrites } from "../../../core/jobs/job-outcome.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { gaveUpFetch } from "../../item/core/fetch-result.ts";
import { readerOf } from "./source-readers.ts";

export function exhaustedFetch(db: Database, job: Readonly<ClaimedIntakeJob>): JobWrites {
  return gaveUpFetch(db, job.itemId, readerOf(job.address).gaveUpNote?.(job) ?? null);
}
