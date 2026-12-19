import assert from "node:assert/strict";

import { claimNextDue, executeClaimed } from "../src/core/compose/jobs.ts";
import type { ClaimedRow } from "../src/core/kernel/job-outcome.ts";
import { sentTask } from "./bot-kinds-fixtures.ts";
import { pastDeadline } from "./bot-task-fixtures.ts";
import { atClock } from "./clock-fixtures.ts";
import type { Instance } from "./instance.ts";
import { jobRow } from "./job-fixtures.ts";

export async function claimedAgain(
  instance: Instance,
  job: Readonly<ClaimedRow>,
): Promise<Readonly<ClaimedRow>> {
  instance.database.exec(
    "update jobs set state = 'done', claim_expires = null where id <> ? and state <> 'done'",
    job.id,
  );
  instance.database.exec(
    "update jobs set next_attempt_at = ?, claim_expires = null where id = ?",
    Date.now(),
    job.id,
  );

  const claimed = await claimNextDue(instance.core.db);

  assert.equal(claimed?.id, job.id);

  assert.ok(claimed !== null, `Job ${String(job.id)} was not claimed`);

  return claimed;
}

export async function unansweredClaim(instance: Instance, job: Readonly<ClaimedRow>) {
  const sent = await sentTask(instance, job);

  pastDeadline(instance, sent.id);

  return sent;
}

export async function retryAfterTimeout(instance: Instance, job: Readonly<ClaimedRow>) {
  const now = Date.now();

  await atClock(
    () => now,
    () => executeClaimed(instance.core, job),
  );

  const retry = jobRow(instance, job.id);

  return { state: retry.state, attempts: retry.attempts, delay: retry.next_attempt_at - now };
}
