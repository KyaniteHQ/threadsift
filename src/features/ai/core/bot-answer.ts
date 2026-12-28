import { z } from "zod";

import { answerRefused } from "../../../core/ai-tasks/ai-task-lifecycle.ts";
import { GROK_BOT_EXECUTOR } from "../../../core/ai-tasks/ai-task-state.ts";
import type { AiTaskRow } from "../../../core/ai-tasks/ai-task-state.ts";
import { ERROR_TEXT_MAX } from "../../../core/contract/grok-bot-contract.ts";
import type { JobPorts, JobWrites } from "../../../core/jobs/job-outcome.ts";
import { enqueueQuietly } from "../../../core/jobs/job-rows.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { report } from "../../../core/kernel/failure-log.ts";
import { evenIfOvertaken, guardedBatch } from "../../../core/kernel/guards.ts";
import { acceptsAnswer, awaitsAnswer } from "./ai-task-progress.ts";
import type { BotResult } from "./bot-task-answering.ts";
import { botKindOf } from "./bot-task-kinds.ts";
import type { BotTaskKinds } from "./bot-task-kinds.ts";
import { answeredWrites, reportedWrites } from "./bot-task-rows.ts";

export const BotAnswerSchema = z.union([
  z.strictObject({ result: z.unknown() }),
  z.strictObject({ error: z.string().min(1).max(ERROR_TEXT_MAX) }),
]);

type AnswerOutcome =
  | { readonly kind: "accepted" }
  | { readonly kind: "unsupported" }
  | { readonly kind: "closed" }
  | { readonly kind: "invalid"; readonly reasons: string };

type StoredAnswer =
  | { readonly kind: "result"; readonly body: Readonly<BotResult> }
  | { readonly kind: "error"; readonly text: string };

type Intake = Exclude<AnswerOutcome, { kind: "accepted" }> | { kind: "write"; writes: JobWrites };

const CLOSED: Intake = { kind: "closed" };

function intakeOf(
  db: Database,
  task: Readonly<AiTaskRow>,
  { tasks, answer, now }: Readonly<{ tasks: BotTaskKinds; answer: StoredAnswer; now: number }>,
): Intake {
  const kind = botKindOf(tasks, task);

  if (task.executor !== GROK_BOT_EXECUTOR || kind === null) return { kind: "unsupported" };

  if (!awaitsAnswer(task, now)) return CLOSED;

  if (answer.kind === "error") {
    report("grok-bot-error", { taskId: task.id, jobId: task.jobId ?? 0 });

    return { kind: "write", writes: reportedWrites(db, task, now) };
  }

  const parsed = kind.parse(task.context ?? "", answer.body);

  if (parsed.kind === "invalid") return { kind: "invalid", reasons: parsed.reasons };

  return {
    kind: "write",
    writes: answeredWrites(db, task, { resultText: parsed.normalized, now }),
  };
}

async function committed(
  ports: JobPorts,
  task: Readonly<AiTaskRow>,
  writes: JobWrites,
): Promise<AnswerOutcome> {
  if (!(await guardedBatch(ports.db, acceptsAnswer(task), writes))) {
    return { kind: "closed" };
  }

  if (task.jobId !== null) await enqueueQuietly(ports, [task.jobId], 0);

  return { kind: "accepted" };
}

export async function acceptBotAnswer(
  ports: JobPorts,
  tasks: BotTaskKinds,
  task: Readonly<AiTaskRow>,
  answer: StoredAnswer,
): Promise<AnswerOutcome> {
  const now = Date.now();
  const intake = intakeOf(ports.db, task, { tasks, answer, now });

  if (intake.kind === "invalid" && task.jobId === null) {
    await evenIfOvertaken(answerRefused(ports.db, task.id));
  }

  if (intake.kind !== "write") return intake;

  return committed(ports, task, intake.writes);
}
