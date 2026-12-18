import { sql } from "drizzle-orm";

import { report } from "../../../core/kernel/failure-log.ts";
import type {
  ClaimedIntakeJob,
  JobPorts,
  SettledOutcome,
} from "../../../core/kernel/job-outcome.ts";
import { items } from "../../../core/kernel/schema.ts";
import { settledFetch, settledThread } from "../../item/core/fetch-content.ts";
import type { ApiRead } from "./x-api-read.ts";
import { storedOf } from "./x-api-stored.ts";
import { NOTE_OF_REFUSAL } from "./x-refusal.ts";
import { fewerXRepliesThanStored, holdsAtLeastStoredXReplies } from "./x-stored-replies.ts";

function pendingDigestIs(itemId: number, pending: string | null) {
  return sql`exists (select 1 from ${items} where ${items.id} = ${itemId} and ${items.pendingDigest} is ${pending})`;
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
  const { thread, stopped, pending } = read;
  const unchanged = pendingDigestIs(job.itemId, pending);
  const rebuild = () => reselected(ports, job, read, deadline);

  if (await fewerXRepliesThanStored(ports.db, job.itemId, thread)) {
    if (stopped === null) report("x-fetch-refused", { category: "fewer-replies" });

    const refused = await settledFetch(
      ports,
      job,
      { status: "unreadable", note: stopped ?? NOTE_OF_REFUSAL["fewer-replies"] },
      deadline,
      null,
    );

    return { ...refused, precondition: { holds: unchanged, rebuild } };
  }

  const outcome = await settledThread(ports, job, thread, deadline, null, stopped);
  const holds = holdsAtLeastStoredXReplies(job.itemId, thread);

  return {
    ...outcome,
    precondition: {
      holds: sql`${unchanged} and ${holds} and ${outcome.precondition?.holds ?? sql`1`}`,
      rebuild,
    },
  };
}
