import { sql } from "drizzle-orm";

import { report } from "../../../core/kernel/failure-log.ts";
import type { ClaimedJob, JobPorts, SettledOutcome } from "../../../core/kernel/job-outcome.ts";
import { settledFetch, settledThread } from "../../item/core/fetch-content.ts";
import type { ApiRead } from "./x-api-read.ts";
import { NOTE_OF_REFUSAL } from "./x-refusal.ts";
import { fewerXRepliesThanStored, holdsAtLeastStoredXReplies } from "./x-stored-replies.ts";

export async function apiPublished(
  ports: JobPorts,
  job: Readonly<ClaimedJob>,
  { thread, stopped }: Readonly<ApiRead>,
  deadline: AbortSignal,
): Promise<SettledOutcome> {
  if (await fewerXRepliesThanStored(ports.db, job.itemId, thread)) {
    if (stopped === null) report("x-fetch-refused", { category: "fewer-replies" });

    return settledFetch(
      ports,
      job,
      { status: "unreadable", note: stopped ?? NOTE_OF_REFUSAL["fewer-replies"] },
      deadline,
      null,
    );
  }

  const outcome = await settledThread(ports, job, thread, deadline, null, stopped);
  const holds = holdsAtLeastStoredXReplies(job.itemId, thread);

  return {
    ...outcome,
    precondition: {
      holds: sql`${holds} and ${outcome.precondition?.holds ?? sql`1`}`,
      rebuild: () => apiPublished(ports, job, { status: "x-api", thread, stopped }, deadline),
    },
  };
}
