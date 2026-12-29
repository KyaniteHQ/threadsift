import assert from "node:assert/strict";

import { executeClaimed } from "../src/core/compose/jobs.ts";
import type { ClaimedRow } from "../src/core/jobs/job-outcome.ts";
import { isLastAttempt } from "../src/core/jobs/job-retry.ts";
import { acceptedByBot, claimedBotJob, reclaimedJob, selectGrokBot } from "./bot-task-fixtures.ts";
import { answered } from "./bot-task-http.ts";
import { taskRow, taskRows } from "./bot-task-rows.ts";
import type { Instance, Json } from "./instance.ts";
import { requeued } from "./job-fixtures.ts";
import { REDDIT_THREAD, paste } from "./library-fixtures.ts";

export const DIGEST_ANSWER = {
  title: "Quasar lattice",
  topic: "Quasars",
  tags: ["quasar"],
  summary: "A short summary.",
  keyPoints: ["One point"],
};

export const THREAD_ANSWER = { ...DIGEST_ANSWER, keptComments: ["t1_c1"] };

export const undigestedThread = (instance: Instance): Promise<number> =>
  paste(instance, "thread", {
    title: "A thread",
    url: "https://www.reddit.com/r/science/comments/q1/a_thread/",
    content: JSON.stringify(REDDIT_THREAD),
    noDigest: true,
  });

export const digestCount = (instance: Instance, itemId: number): number =>
  instance.database.rowCount("digests", "item_id = ?", itemId);

interface Sent {
  readonly id: number;
  readonly token: string;
  readonly context: string;
  readonly job: ClaimedRow;
}

interface Counters {
  readonly staleRequeues: number;
}

export async function sentTask(
  instance: Instance,
  job: Readonly<ClaimedRow>,
  counters: Readonly<Partial<Counters>> = {},
): Promise<Sent> {
  const lastAttempt = isLastAttempt(job.attempts);

  await selectGrokBot(instance);
  requeued(instance, job.id, lastAttempt ? 0 : job.attempts);
  await executeClaimed(instance.core, await claimedBotJob(instance, job.id));

  const task = taskRows(instance, "job_id = ?", job.id).at(-1);

  assert.ok(task !== undefined, `the run of job ${String(job.id)} started no task`);

  const { token } = acceptedByBot(instance, task.id);

  instance.database.exec(
    "update jobs set attempts = ?, stale_requeues = ? where id = ?",
    job.attempts,
    counters.staleRequeues ?? job.staleRequeues,
    job.id,
  );

  return {
    id: task.id,
    token,
    context: taskRow(instance, task.id).context ?? "",
    job: await reclaimedJob(instance, job),
  };
}

export async function answeredAs(
  instance: Instance,
  {
    answer,
    job,
    counters,
    between,
  }: Readonly<{
    answer: Json;
    job: Readonly<ClaimedRow>;
    counters?: Readonly<Partial<Counters>>;
    between?: () => void;
  }>,
): Promise<Sent> {
  const sent = await sentTask(instance, job, counters);

  between?.();

  await postResult(instance, sent, answer);
  return sent;
}

async function postResult(instance: Instance, sent: Readonly<Sent>, result: Json): Promise<void> {
  const response = await answered(instance, sent, { result });
  assert.equal(response.status, 204, response.text);
}

export async function applyBotResult(
  instance: Instance,
  sent: Readonly<Sent>,
  result: Json,
): Promise<void> {
  await postResult(instance, sent, result);
  await executeClaimed(instance.core, sent.job);
}
