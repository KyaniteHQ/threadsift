import { sql } from "drizzle-orm";

import type { AiTaskRow } from "../../../core/ai-tasks/ai-task-state.ts";
import { spellingOf } from "../../../core/contract/link-place.ts";
import { statusIdOf } from "../../../core/contract/links.ts";
import { X_INTAKE_TASK } from "../../../core/contract/x-intake-contract.ts";
import type { IntakeAnswer } from "../../../core/contract/x-intake-contract.ts";
import { suppliedDigestOf } from "../../../core/digest-state/supplied-digest.ts";
import type { JobPorts } from "../../../core/jobs/job-outcome.ts";
import { enqueueItemJobs, enqueueQuietly } from "../../../core/jobs/job-rows.ts";
import { logFailure, loggable, report } from "../../../core/kernel/failure-log.ts";
import { guardHolds, guardedBatch } from "../../../core/kernel/guards.ts";
import { holdsNoRestore } from "../../../core/library-hold/restore-hold.ts";
import { acceptsAnswer } from "../../ai/core/ai-task-progress.ts";
import {
  intakeLive,
  liveIntakeItem,
  refusedAnswer,
  staleIntake,
  storedIntake,
  unavailableIntake,
} from "./x-intake-writes.ts";
import type { IntakeTask } from "./x-intake-writes.ts";
import { readFetchedThread } from "./x-replies-ranked.ts";
import { readXBotThreadValue } from "./x-thread.ts";

type IntakeOutcome =
  | { readonly kind: "accepted" }
  | { readonly kind: "unsupported" }
  | { readonly kind: "closed" }
  | { readonly kind: "invalid"; readonly reasons: string; readonly logged: string };

type IntakeItem = Readonly<NonNullable<Awaited<ReturnType<typeof liveIntakeItem>>>>;

const CLOSED: IntakeOutcome = { kind: "closed" };

function intakeTaskOf(task: Readonly<AiTaskRow>): IntakeTask | null {
  const { jobId, itemId } = task;

  return jobId === null || itemId === null ? null : { ...task, jobId, itemId };
}

async function refused(ports: JobPorts, task: IntakeTask): Promise<IntakeOutcome> {
  if (await guardHolds(ports.db, acceptsAnswer(task))) await staleIntake(ports, task);

  return CLOSED;
}

async function stored(
  ports: JobPorts,
  task: IntakeTask,
  item: IntakeItem,
  answer: Extract<IntakeAnswer, { content: string }>,
): Promise<IntakeOutcome> {
  const { db } = ports;
  const statusId = statusIdOf(item.normalizedUrl);

  if (statusId === null) return CLOSED;

  const read = readXBotThreadValue(answer.content);

  if (read.kind === "refused") {
    return { kind: "invalid", reasons: read.reason, logged: read.logged };
  }

  const digest = answer.digest ?? (await suppliedDigestOf(db, task.itemId))?.digest ?? null;
  const picks = digest?.keptComments ?? [];
  const parsed = await readFetchedThread(db, task.itemId, statusId, read.value, picks);

  if (parsed.kind === "refused") {
    return {
      kind: "invalid",
      reasons: parsed.reason,
      logged: `thread-rule ${parsed.reason.replaceAll(/\d+/gu, "#")}`,
    };
  }

  const written = await guardedBatch(
    db,
    intakeLive(task),
    storedIntake(db, task, {
      address: spellingOf(item),
      thread: parsed.thread,
      digest: digest === null ? null : JSON.stringify(digest),
    }),
  );

  if (!written) return refused(ports, task);

  await enqueueItemJobs(ports, task.itemId);

  return { kind: "accepted" };
}

export async function acceptIntake(
  ports: JobPorts,
  task: Readonly<AiTaskRow>,
  answer: Readonly<IntakeAnswer>,
): Promise<IntakeOutcome> {
  if (task.kind !== X_INTAKE_TASK) return { kind: "unsupported" };

  const intake = intakeTaskOf(task);

  if (intake === null) return CLOSED;

  const item = await liveIntakeItem(ports.db, intake);

  if (item === null) return refused(ports, intake);

  if ("unavailable" in answer) {
    const live = sql`${intakeLive(intake)} and ${holdsNoRestore(ports.db)}`;

    if (!(await guardedBatch(ports.db, live, unavailableIntake(ports.db, intake)))) {
      return refused(ports, intake);
    }

    await enqueueItemJobs(ports, intake.itemId);

    return { kind: "accepted" };
  }

  return stored(ports, intake, item, answer);
}

export async function refusedIntake(
  ports: JobPorts,
  task: Readonly<AiTaskRow>,
  logged: string,
): Promise<void> {
  const intake = task.kind === X_INTAKE_TASK ? intakeTaskOf(task) : null;

  if (intake === null) return;

  const counted = await refusedAnswer(ports.db, intake, Date.now()).catch((cause: unknown) => {
    logFailure("grok-bot-answer-refusal-not-counted", { taskId: intake.id }, cause);

    return null;
  });

  if (counted === null) return;

  report("grok-bot-answer-refused", {
    taskId: intake.id,
    itemId: intake.itemId,
    refusals: counted.refusals,
    issues: loggable(logged),
  });

  if (counted.resend) await enqueueQuietly(ports, [intake.jobId], 0);
}
