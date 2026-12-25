import { FETCH_DEADLINE_MS } from "../../../core/contract/request-waits.ts";
import { capturedPage } from "../../../core/kernel/captured-page.ts";
import type { ClaimedIntakeJob, JobOutcome, JobPorts } from "../../../core/kernel/job-outcome.ts";
import { defineItemJob } from "../../../core/kernel/job-spec.ts";
import { fetchClosed, fetchClosing } from "./fetch-closing.ts";
import { exhaustedFetch } from "./fetch-exhausted.ts";
import { readJob } from "./fetch-read.ts";
import { outcomeOfFetched } from "./fetch-settle.ts";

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
