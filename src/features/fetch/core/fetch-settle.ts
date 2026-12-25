import type { ClaimedIntakeJob, JobOutcome, JobPorts } from "../../../core/jobs/job-outcome.ts";
import { isLastAttempt } from "../../../core/jobs/job-retry.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { settledFetch } from "../../item/core/fetch-content.ts";
import { failedFetch } from "../../item/core/fetch-result.ts";
import type { Fetched } from "../../source/core/details.ts";

function rateLimitGaveUp(db: Database, job: Readonly<ClaimedIntakeJob>): JobOutcome {
  return { writes: failedFetch(db, job.itemId, "rate-limited", null), failedAttempt: true };
}

function waitingOutcome(
  db: Database,
  job: Readonly<ClaimedIntakeJob>,
  { until, limited, wait }: Readonly<Extract<Fetched, { status: "waiting" }>>,
): JobOutcome {
  if (limited && isLastAttempt(job.attempts)) return rateLimitGaveUp(db, job);

  return { deferredUntil: until, wait, countsAttempt: limited };
}

export function outcomeOfFetched(
  ports: JobPorts,
  job: Readonly<ClaimedIntakeJob>,
  fetched: Readonly<Fetched>,
  deadline: AbortSignal,
): Promise<JobOutcome> | JobOutcome {
  if (fetched.status === "waiting") return waitingOutcome(ports.db, job, fetched);

  return settledFetch(ports, job, fetched, deadline, null);
}
