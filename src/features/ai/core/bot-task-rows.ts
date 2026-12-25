import { and, desc, eq, lte, ne, sql } from "drizzle-orm";
import type { SQL, SQLWrapper } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";

import {
  ENDED_TEXT,
  GROK_BOT_EXECUTOR,
  REPORTED,
  RUNNING,
  TEXT_DROPPED,
} from "../../../core/ai-tasks/ai-task-state.ts";
import type { AiTaskRow } from "../../../core/ai-tasks/ai-task-state.ts";
import type { AiRefusal } from "../../../core/contract/ai-contract.ts";
import { GROK_BOT_WAIT } from "../../../core/contract/job-contract.ts";
import { holding } from "../../../core/jobs/job-rows.ts";
import { waitingFor, wokenJob, wokenJobs } from "../../../core/jobs/job-waiting.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { guardHolds, guardedBatch } from "../../../core/kernel/guards.ts";
import { aiTasks } from "../../../core/schema/schema.ts";
import type { JobClaim } from "../../../core/schema/schema.ts";
import { NOT_SENT, UNSENT, openTask, resendDue, resendRequested } from "./ai-task-progress.ts";

type Held = JobClaim;

const ABANDONED_REFUSAL = "abandoned";

const BOT_ERROR: AiRefusal = "bot-error";

export async function latestTask(db: Database, jobId: number): Promise<AiTaskRow | null> {
  const [task] = await db
    .select()
    .from(aiTasks)
    .where(and(eq(aiTasks.jobId, jobId), eq(aiTasks.executor, GROK_BOT_EXECUTOR)))
    .orderBy(desc(aiTasks.id))
    .limit(1);

  return task ?? null;
}

export async function sentTask(
  db: Database,
  claim: SQL | undefined,
  { taskId, now }: Readonly<{ taskId: number; now: number }>,
): Promise<void> {
  await db
    .update(aiTasks)
    .set({ sentAt: now })
    .where(and(eq(aiTasks.id, taskId), RUNNING, NOT_SENT, claim));
}

export async function renewedCredential(
  db: Database,
  job: Readonly<Held>,
  { taskId, callbackHash }: Readonly<{ taskId: number; callbackHash: string }>,
): Promise<boolean> {
  const [renewed] = await db
    .update(aiTasks)
    .set({ callbackHash, answerRefusals: 0 })
    .where(and(eq(aiTasks.id, taskId), UNSENT, holding(job)))
    .returning({ id: aiTasks.id });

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
  return [
    db
      .update(aiTasks)
      .set({
        ...TEXT_DROPPED,
        state: task.jobId === null ? "done" : "running",
        result: resultText,
        answeredAt: now,
      })
      .where(openTask(task.id)),
    ...jobDue(db, task, now),
  ];
}

export function reportedWrites(
  db: Database,
  task: Readonly<Pick<AiTaskRow, "id" | "jobId">>,
  now: number,
): ReadonlyArray<BatchItem<"sqlite">> {
  return [
    db
      .update(aiTasks)
      .set({
        ...TEXT_DROPPED,
        state: task.jobId === null ? "failed" : "reported",
        result: null,
        refusal: BOT_ERROR,
        sentAt: sql`coalesce(${aiTasks.sentAt}, ${now})`,
      })
      .where(openTask(task.id)),
    ...jobDue(db, task, now),
  ];
}

export async function chargedReport(
  db: Database,
  job: Readonly<Held>,
  taskId: number,
): Promise<void> {
  await guardedBatch(db, holding(job), [
    db
      .update(aiTasks)
      .set({ ...ENDED_TEXT, state: "failed" })
      .where(and(eq(aiTasks.id, taskId), REPORTED)),
  ]);
}

type TimeOut = "timed-out" | "claim-lost" | "changed";

export async function timedOutTask(
  db: Database,
  job: Readonly<Held>,
  { taskId, now }: Readonly<{ taskId: number; now: number }>,
): Promise<TimeOut> {
  const expired = and(openTask(taskId), lte(aiTasks.deadline, now));

  const wrote = await guardedBatch(
    db,
    sql`${holding(job)} and exists (select 1 from ${aiTasks} where ${expired})`,
    [
      db
        .update(aiTasks)
        .set({ ...ENDED_TEXT, state: "failed", result: null, refusal: "timeout", status: null })
        .where(expired),
    ],
  );

  if (wrote) return "timed-out";

  return (await guardHolds(db, holding(job))) ? "changed" : "claim-lost";
}

function abandoned(db: Database, ...unless: ReadonlyArray<SQL>) {
  return db
    .update(aiTasks)
    .set({
      ...ENDED_TEXT,
      state: "failed",
      result: null,
      refusal: ABANDONED_REFUSAL,
      status: null,
    })
    .where(and(eq(aiTasks.executor, GROK_BOT_EXECUTOR), RUNNING, ...unless));
}

export function abandonedTasks(db: Database, keeping: string) {
  return abandoned(db, ne(aiTasks.kind, keeping), ne(aiTasks.purpose, "release-wake"));
}

export function replacedBotWrites(db: Database, now: number): ReadonlyArray<BatchItem<"sqlite">> {
  return [abandoned(db), wokenJobs(db, now, waitingFor(GROK_BOT_WAIT))];
}

export async function rejectedAnswer(db: Database, taskId: number): Promise<void> {
  await db
    .update(aiTasks)
    .set({ answerRefusals: sql`${aiTasks.answerRefusals} + 1` })
    .where(openTask(taskId));
}

export function answeredTask(db: Database, taskId: number, now: number) {
  return db
    .update(aiTasks)
    .set({ ...TEXT_DROPPED, answeredAt: now })
    .where(and(eq(aiTasks.id, taskId), RUNNING));
}

export async function countedRefusal(
  db: Database,
  task: Readonly<{ id: number; jobId: number }>,
  live: Readonly<SQLWrapper>,
  now: number,
) {
  const refused = sql`${aiTasks.answerRefusals} + 1`;

  const [counted] = await db.batch([
    db
      .update(aiTasks)
      .set({
        answerRefusals: refused,
        deadline: sql`case when ${resendDue(refused)} then ${now} else ${aiTasks.deadline} end`,
      })
      .where(and(eq(aiTasks.id, task.id), live))
      .returning({
        refusals: aiTasks.answerRefusals,
        resend: resendDue(aiTasks.answerRefusals).mapWith(Boolean),
      }),
    wokenJob(db, task.jobId, now, resendRequested(task.id, now)),
  ]);

  return counted[0] ?? null;
}
