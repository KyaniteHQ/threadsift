import { and, eq, isNotNull } from "drizzle-orm";
import { z } from "zod";

import { refusedAi } from "../../../core/contract/ai-contract.ts";
import type { VerifyResultSchema } from "../../../core/contract/ai-settings-contract.ts";
import { ModelDigestSchema } from "../../../core/contract/digest-schema.ts";
import { VERIFY_WAIT_MS } from "../../../core/contract/grok-bot-contract.ts";
import { pause } from "../../../core/contract/pause.ts";
import { completedAiTask, failedAiTask } from "../../../core/kernel/ai-task-rows.ts";
import { reportedError, stateOf } from "../../../core/kernel/ai-task-state.ts";
import type { AiTaskRow } from "../../../core/kernel/ai-task-state.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { parsedJson } from "../../../core/kernel/parsed-json.ts";
import { aiTasks } from "../../../core/kernel/schema.ts";

const VERIFY_POLL_MS = 1000;

export type Verified = z.infer<typeof VerifyResultSchema>;

const BotRefusalSchema = z.enum([
  "wrong-key",
  "unreachable",
  "timeout",
  "refused",
  "not-configured",
  "secret-missing",
  "no-json",
]);

type BotRefusal = z.infer<typeof BotRefusalSchema>;

export type BotVerdict =
  | Extract<Verified, { readonly kind: "done" }>
  | { readonly kind: "refused"; readonly reason: BotRefusal; readonly status: number | null }
  | { readonly kind: "send-timeout" }
  | { readonly kind: "queue-full" }
  | { readonly kind: "bot-error" }
  | { readonly kind: "rejected-answer" };

export function asVerified(verdict: BotVerdict): Verified {
  switch (verdict.kind) {
    case "done":
    case "refused":
      return verdict;
    case "send-timeout":
    case "rejected-answer":
      return refusedAi("timeout");
    case "queue-full":
    case "bot-error":
      return refusedAi("provider-busy");
    default: {
      const exhaustive: never = verdict;

      return exhaustive;
    }
  }
}

type VerifyStage =
  | { readonly kind: "waiting" }
  | { readonly kind: "answered" }
  | { readonly kind: "failed" }
  | { readonly kind: "timed-out" };

function verifyStage(
  task: Readonly<Pick<AiTaskRow, "state" | "sentAt" | "answeredAt" | "deadline">>,
  { now, endsAt }: Readonly<{ now: number; endsAt: number }>,
): VerifyStage {
  const state = stateOf(task);

  switch (state) {
    case "unsent":
    case "sent":
      return now >= Math.min(endsAt, task.deadline) ? { kind: "timed-out" } : { kind: "waiting" };
    case "answered":
    case "applied":
      return { kind: "answered" };
    case "failed":
      return { kind: "failed" };
    default: {
      const exhaustive: never = state;

      return exhaustive;
    }
  }
}

async function readTask(db: Database, taskId: number) {
  const [task] = await db
    .select()
    .from(aiTasks)
    .where(and(eq(aiTasks.id, taskId), isNotNull(aiTasks.callbackHash)));

  return task ?? null;
}

function timeoutOf(task: Readonly<Pick<AiTaskRow, "sentAt" | "answerRefusals">>): BotVerdict {
  if (task.sentAt === null) return { kind: "send-timeout" };

  return task.answerRefusals > 0 ? { kind: "rejected-answer" } : refusedAi("timeout");
}

function refusalOf(task: Readonly<AiTaskRow>): BotVerdict {
  if (reportedError(task)) return { kind: "bot-error" };

  const parsed = BotRefusalSchema.safeParse(task.refusal);
  const reason = parsed.success ? parsed.data : "unreachable";

  return reason === "timeout" ? timeoutOf(task) : refusedAi(reason, task.status);
}

async function answeredDigest(db: Database, task: Readonly<AiTaskRow>): Promise<BotVerdict> {
  const parsed = parsedJson(ModelDigestSchema, task.result ?? "");

  if (parsed === null) {
    await failedAiTask(db, task.id, { reason: "no-json", status: null });

    return refusedAi("no-json");
  }

  const digest = { ...parsed, keptComments: [] };

  await completedAiTask(db, { taskId: task.id, result: digest });

  return { kind: "done", digest, taskId: task.id };
}

async function timedOut(db: Database, taskId: number): Promise<boolean> {
  const [failed] = await failedAiTask(db, taskId, { reason: "timeout", status: null }).returning();

  return failed !== undefined;
}

async function waitStep(
  db: Database,
  context: Readonly<{ taskId: number; endsAt: number; signal: AbortSignal }>,
): Promise<BotVerdict> {
  const { taskId, endsAt, signal } = context;
  const task = await readTask(db, taskId);

  if (task === null) return refusedAi("unreachable");

  const stage = verifyStage(task, { now: signal.aborted ? endsAt : Date.now(), endsAt });

  switch (stage.kind) {
    case "answered":
      return answeredDigest(db, task);
    case "failed":
      return refusalOf(task);
    case "timed-out":
      return (await timedOut(db, taskId)) ? timeoutOf(task) : waitStep(db, context);
    case "waiting":
      await pause(VERIFY_POLL_MS, signal);

      return waitStep(db, context);
    default: {
      const exhaustive: never = stage;

      return exhaustive;
    }
  }
}

export function awaitVerifiedDigest(
  db: Database,
  { taskId, signal }: Readonly<{ taskId: number; signal: AbortSignal }>,
): Promise<BotVerdict> {
  return waitStep(db, { taskId, signal, endsAt: Date.now() + VERIFY_WAIT_MS });
}
