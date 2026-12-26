import { and, desc, eq, sql } from "drizzle-orm";
import type { SQLWrapper } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";

import {
  abandonedBotTasks,
  answerRefusedForResend,
  answeredAiTask,
  chargedAiTask,
  credentialRenewed,
  reportedAiTask,
  timedOutAiTask,
} from "../../../core/ai-tasks/ai-task-lifecycle.ts";
import { GROK_BOT_EXECUTOR, UNANSWERED } from "../../../core/ai-tasks/ai-task-state.ts";
import type { AiTaskRow } from "../../../core/ai-tasks/ai-task-state.ts";
import { GROK_BOT_WAIT } from "../../../core/contract/job-contract.ts";
import { holding } from "../../../core/jobs/job-rows.ts";
import { wokenJob, wokenWaits } from "../../../core/jobs/job-waiting.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { guardHolds, guardedBatch } from "../../../core/kernel/guards.ts";
import { aiTasks } from "../../../core/schema/schema.ts";
import type { JobClaim } from "../../../core/schema/schema.ts";
import { TIMED_OUT, isRunning, resendRequested } from "./ai-task-progress.ts";

type Held = JobClaim;

export async function latestTask(db: Database, jobId: number): Promise<AiTaskRow | null> {
  const [task] = await db
    .select()
    .from(aiTasks)
    .where(and(eq(aiTasks.jobId, jobId), eq(aiTasks.executor, GROK_BOT_EXECUTOR)))
    .orderBy(desc(aiTasks.id))
    .limit(1);

  return task ?? null;
}

export async function hasRunningTask(db: Database, jobId: number, kind: string): Promise<boolean> {
  const task = await latestTask(db, jobId);

  return task !== null && task.kind === kind && isRunning(task);
}

export function latestTaskTimedOut(jobId: number, kind: string) {
  return sql<
    number | null
  >`(select coalesce((${UNANSWERED}) or (${TIMED_OUT}), 0) from ${aiTasks} where ${aiTasks.jobId} = ${jobId} and ${aiTasks.kind} = ${kind} order by ${aiTasks.id} desc limit 1)`;
}

export async function renewedCredential(
  db: Database,
  job: Readonly<Held>,
  { taskId, callbackHash }: Readonly<{ taskId: number; callbackHash: string }>,
): Promise<boolean> {
  const [renewed] = await credentialRenewed(db, taskId, callbackHash, holding(job));

  return renewed !== undefined;
}

function jobDue(
  db: Database,
  task: Readonly<Pick<AiTaskRow, "jobId">>,
  now: number,
): ReadonlyArray<BatchItem<"sqlite">> {
  if (task.jobId === null) return [];

  return [wokenJob(db, task.jobId, now)];
}

export function answeredWrites(
  db: Database,
  task: Readonly<Pick<AiTaskRow, "id" | "jobId">>,
  { resultText, now }: Readonly<{ resultText: string; now: number }>,
): ReadonlyArray<BatchItem<"sqlite">> {
  return [answeredAiTask(db, task, now, resultText), ...jobDue(db, task, now)];
}

export function reportedWrites(
  db: Database,
  task: Readonly<Pick<AiTaskRow, "id" | "jobId">>,
  now: number,
): ReadonlyArray<BatchItem<"sqlite">> {
  return [reportedAiTask(db, task, now), ...jobDue(db, task, now)];
}

export async function chargedReport(
  db: Database,
  job: Readonly<Held>,
  taskId: number,
): Promise<void> {
  await guardedBatch(db, holding(job), [chargedAiTask(db, taskId)]);
}

type TimeOut = "timed-out" | "claim-lost" | "changed";

export async function timedOutTask(
  db: Database,
  job: Readonly<Held>,
  { taskId, now }: Readonly<{ taskId: number; now: number }>,
): Promise<TimeOut> {
  const { holds, write } = timedOutAiTask(db, taskId, now);

  if (await guardedBatch(db, and(holding(job), holds) ?? holds, [write])) return "timed-out";

  return (await guardHolds(db, holding(job))) ? "changed" : "claim-lost";
}

export function replacedBotWrites(db: Database, now: number): ReadonlyArray<BatchItem<"sqlite">> {
  return [abandonedBotTasks(db), wokenWaits(db, GROK_BOT_WAIT, now)];
}

export async function countedRefusal(
  db: Database,
  task: Readonly<{ id: number; jobId: number }>,
  live: Readonly<SQLWrapper>,
  now: number,
) {
  const [counted] = await db.batch([
    answerRefusedForResend(db, task.id, live, now),
    wokenJob(db, task.jobId, now, resendRequested(task.id, now)),
  ]);

  return counted[0] ?? null;
}
