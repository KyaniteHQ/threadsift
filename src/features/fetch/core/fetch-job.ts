import { FETCH_DEADLINE_MS } from "../../../core/contract/request-waits.ts";
import { capturedPage } from "../../../core/kernel/captured-page.ts";
import type { ClaimedIntakeJob, JobOutcome, JobPorts } from "../../../core/kernel/job-outcome.ts";
import { defineItemJob } from "../../../core/kernel/job-spec.ts";
import { xIntakeKind } from "../../x/core/x-intake.ts";
import { xVerifyHandler } from "../../x/core/x-verify-job.ts";
import { fetchClosed, fetchClosing } from "./fetch-closing.ts";
import { exhaustedFetch } from "./fetch-exhausted.ts";
import { readJob } from "./fetch-read.ts";
import { outcomeOfFetched } from "./fetch-settle.ts";

async function attemptFetch(ports: JobPorts, job: Readonly<ClaimedIntakeJob>): Promise<JobOutcome> {
  const read = await readJob(ports, job, await capturedPage(ports.db, job.itemId));

  if (read.kind === "bot") return xIntakeKind.attempt(ports, job);

  const { fetched, deadline } = read;

  return outcomeOfFetched(ports, job, fetched, deadline);
}

const fetchHandler = defineItemJob("fetch", {
  deadlineMs: FETCH_DEADLINE_MS,
  attempt: attemptFetch,
  exhausted: exhaustedFetch,
  closing: fetchClosing,
  afterClosed: fetchClosed,
});

export const FETCH_HANDLERS = {
  fetch: fetchHandler,
  x_verify: xVerifyHandler,
};
