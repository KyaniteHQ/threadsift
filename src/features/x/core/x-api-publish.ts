import { sql } from "drizzle-orm";

import { suppliedIdOf } from "../../../core/digest-state/supplied-digest.ts";
import type { ClaimedIntakeJob, JobPorts, SettledOutcome } from "../../../core/jobs/job-outcome.ts";
import { report } from "../../../core/kernel/failure-log.ts";
import { guardHolds } from "../../../core/kernel/guards.ts";
import { highlightsAre } from "../../../core/x-verifications/highlighted-comments.ts";
import { settledFetch, settledThread } from "../../item/core/fetch-content.ts";
import {
  holdsAtLeastStoredXReplies,
  holdsEveryStoredFollowUp,
} from "../../item/core/stored-x-replies.ts";
import type { ApiRead } from "./x-api-read.ts";
import { storedOf } from "./x-api-stored.ts";

function suppliedIs(itemId: number, supplied: number | null) {
  return sql`${suppliedIdOf(sql`${itemId}`)} is ${supplied}`;
}

async function reselected(
  ports: JobPorts,
  job: Readonly<ClaimedIntakeJob>,
  { reads, stopped }: Readonly<ApiRead>,
  deadline: AbortSignal,
): Promise<SettledOutcome> {
  const again = await storedOf(ports.db, job.itemId, reads, stopped);

  return again.status === "x-api"
    ? apiPublished(ports, job, again, deadline)
    : settledFetch(ports, job, again, deadline, null);
}

export async function apiPublished(
  ports: JobPorts,
  job: Readonly<ClaimedIntakeJob>,
  read: Readonly<ApiRead>,
  deadline: AbortSignal,
): Promise<SettledOutcome> {
  const { thread, stopped, supplied, missesFollowUps, highlighted } = read;
  const enough = holdsAtLeastStoredXReplies(job.itemId, thread);
  const holds = missesFollowUps
    ? sql`${enough} and ${holdsEveryStoredFollowUp(job.itemId, thread)}`
    : enough;
  const unchanged = sql`${suppliedIs(job.itemId, supplied)} and ${highlightsAre(job.itemId, highlighted)}`;
  const rebuild = () => reselected(ports, job, read, deadline);

  if (!(await guardHolds(ports.db, holds))) {
    if (stopped === null) report("x-fetch-refused", { category: "fewer-replies" });

    const refused = await settledFetch(
      ports,
      job,
      { status: "unreadable", note: stopped ?? "x-fewer-replies" },
      deadline,
      null,
    );

    return { ...refused, precondition: { holds: unchanged, rebuild } };
  }

  const outcome = await settledThread(ports, job, thread, deadline, null, stopped);

  return {
    ...outcome,
    precondition: {
      holds: sql`${unchanged} and ${holds} and ${outcome.precondition?.holds ?? sql`1`}`,
      rebuild,
    },
  };
}
