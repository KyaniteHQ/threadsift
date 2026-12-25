import { FETCH_DEADLINE_MS } from "../../../core/contract/request-waits.ts";
import type {
  ClaimedIntakeJob,
  JobOutcome,
  JobPorts,
  Closing,
  JobWrites,
} from "../../../core/jobs/job-outcome.ts";
import { defineItemJob } from "../../../core/jobs/job-spec.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { capturedPage } from "../../item/core/captured-page.ts";
import { gaveUpFetch } from "../../item/core/fetch-result.ts";
import { readJob } from "./fetch-read.ts";
import { outcomeOfFetched } from "./fetch-settle.ts";
import { readerOf } from "./source-readers.ts";

function fetchClosing(db: Database, job: Readonly<ClaimedIntakeJob>, how: Closing): JobWrites {
  return readerOf(job.address).closing?.(db, job, how) ?? [];
}

async function fetchClosed(
  ports: JobPorts,
  job: Readonly<ClaimedIntakeJob>,
  closed: boolean,
): Promise<void> {
  await readerOf(job.address).closed?.(ports, job, closed);
}

function exhaustedFetch(db: Database, job: Readonly<ClaimedIntakeJob>): JobWrites {
  return gaveUpFetch(db, job.itemId, readerOf(job.address).gaveUpNote?.(job) ?? null);
}

async function attemptFetch(ports: JobPorts, job: Readonly<ClaimedIntakeJob>): Promise<JobOutcome> {
  const captured = await capturedPage(ports.db, job.itemId);
  const deadline = AbortSignal.timeout(FETCH_DEADLINE_MS);
  const read = await readJob(ports, job, captured, deadline);

  return read.kind === "settled"
    ? read.outcome
    : outcomeOfFetched(ports, job, read.fetched, deadline);
}

export const fetchHandler = defineItemJob("fetch", {
  deadlineMs: FETCH_DEADLINE_MS,
  attempt: attemptFetch,
  exhausted: exhaustedFetch,
  closing: fetchClosing,
  afterClosed: fetchClosed,
});
