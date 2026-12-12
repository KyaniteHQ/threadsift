import { FETCH_DEADLINE_MS } from "../../../core/contract/request-waits.ts";
import { isStoredPage, parkFetch } from "../../../core/kernel/captured-page.ts";
import type { ClaimedJob, JobOutcome, JobPorts } from "../../../core/kernel/job-outcome.ts";
import { defineJob } from "../../../core/kernel/job-spec.ts";
import { failedFetch } from "../../item/core/settle.ts";
import { botFailureNote } from "../../x/core/x-intake-state.ts";
import { xIntakeKind } from "../../x/core/x-intake.ts";
import { xVerifyHandler } from "../../x/core/x-verify-job.ts";
import { fetchClosed, fetchClosing } from "./fetch-closing.ts";
import { readJob } from "./fetch-read.ts";
import { outcomeOfFetched } from "./fetch-settle.ts";

async function attemptFetch(ports: JobPorts, job: Readonly<ClaimedJob>): Promise<JobOutcome> {
  const read = await readJob(ports, job);

  if (read.kind === "bot") return xIntakeKind.attempt(ports, job);

  const { fetched, deadline } = read;

  return outcomeOfFetched(ports, job, fetched, deadline);
}

const fetchHandler = defineJob("fetch", {
  deadlineMs: FETCH_DEADLINE_MS,
  attempt: attemptFetch,
  exhausted: (db, job) => [
    failedFetch(db, job.itemId, "gave-up", botFailureNote(job.id)),
    ...(job.page !== null && isStoredPage(job.page)
      ? [parkFetch(db, { itemId: job.itemId, address: job.address, page: job.page })]
      : []),
  ],
  closing: fetchClosing,
  afterClosed: fetchClosed,
});

export const FETCH_HANDLERS = {
  fetch: fetchHandler,
  x_verify: xVerifyHandler,
};
