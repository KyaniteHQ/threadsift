import { eq, sql } from "drizzle-orm";

import {
  answeredAndCompletedAiTask,
  failedAiTask,
} from "../../../core/ai-tasks/ai-task-lifecycle.ts";
import type { AiTaskRow } from "../../../core/ai-tasks/ai-task-state.ts";
import type { XThreadValue } from "../../../core/contract/x-wire.ts";
import type { JobPorts, JobWrites } from "../../../core/jobs/job-outcome.ts";
import { jobIsOpen } from "../../../core/jobs/job-rows.ts";
import { wakeJob } from "../../../core/jobs/job-waiting.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { items } from "../../../core/schema/schema.ts";
import { acceptsAnswer } from "../../ai/core/ai-task-progress.ts";
import { countedRefusal } from "../../ai/core/bot-task-rows.ts";
import { withdrawnFetch } from "../../item/core/fetch-result.ts";
import { readingStopped } from "../../item/core/item-reading.ts";
import { queuedVerification } from "./x-verify-store.ts";

export type IntakeTask = Readonly<
  Pick<AiTaskRow, "id" | "callbackHash" | "inputRevision"> & {
    jobId: number;
    itemId: number;
  }
>;

export function intakeLive(task: IntakeTask) {
  return sql`${acceptsAnswer(task)} and ${jobIsOpen(task.jobId)} and exists (select 1 from ${items} where ${items.id} = ${task.itemId} and ${items.generation} = ${task.inputRevision})`;
}

export async function intakeItem(db: Database, task: IntakeTask) {
  const [item] = await db
    .select({ normalizedUrl: items.normalizedUrl, originalUrl: items.originalUrl })
    .from(items)
    .where(eq(items.id, task.itemId));

  return item ?? null;
}

function answeredIntake(
  db: Database,
  task: Readonly<Pick<IntakeTask, "id" | "jobId">>,
  result: Readonly<{ unavailable: boolean }>,
): JobWrites {
  return answeredAndCompletedAiTask(db, task, result, Date.now());
}

export function storedIntake(
  db: Database,
  task: IntakeTask,
  stored: Readonly<{
    address: string;
    thread: Readonly<XThreadValue>;
    digest: string | null;
  }>,
): JobWrites {
  return [
    ...answeredIntake(db, task, { unavailable: false }),
    ...readingStopped(db, sql`${task.itemId}`, { answering: task.id }),
    ...queuedVerification(db, { itemId: task.itemId, ...stored }),
  ];
}

export function unavailableIntake(db: Database, task: IntakeTask): JobWrites {
  const { itemId } = task;

  return [
    ...answeredIntake(db, task, { unavailable: true }),
    ...readingStopped(db, sql`${itemId}`, { answering: task.id }),
    ...withdrawnFetch(db, itemId, "status", "bot-unavailable"),
  ];
}

export async function staleIntake(
  ports: JobPorts,
  { id, jobId }: Readonly<Pick<IntakeTask, "id" | "jobId">>,
): Promise<void> {
  await failedAiTask(ports.db, id, { reason: "stale", status: null });
  await wakeJob(ports, jobId);
}

export function refusedAnswer(db: Database, task: IntakeTask, now: number) {
  return countedRefusal(db, task, intakeLive(task), now);
}
