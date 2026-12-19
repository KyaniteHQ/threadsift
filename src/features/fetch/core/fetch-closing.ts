import type { BatchItem } from "drizzle-orm/batch";

import { GITHUB_WAIT } from "../../../core/contract/job-contract.ts";
import type { Database } from "../../../core/kernel/database.ts";
import type { ClaimedIntakeJob, Closing, JobPorts } from "../../../core/kernel/job-outcome.ts";
import { githubClosing } from "../../github/core/github-cooldown.ts";
import { redditClosed, redditClosing } from "../../reddit/core/reddit-account-queue.ts";
import { isRedditJob } from "./fetch-read.ts";

export function fetchClosing(
  db: Database,
  job: Readonly<ClaimedIntakeJob>,
  how: Closing,
): ReadonlyArray<BatchItem<"sqlite">> {
  return [
    ...(isRedditJob(job) ? redditClosing(db, job, how) : []),
    ...(how.kind === "deferred" && how.wait === GITHUB_WAIT ? [githubClosing(db, job)] : []),
  ];
}

export async function fetchClosed(
  ports: JobPorts,
  job: Readonly<ClaimedIntakeJob>,
  closed: boolean,
): Promise<void> {
  if (isRedditJob(job)) await redditClosed(ports, job, closed);
}
