import { and, eq, isNotNull } from "drizzle-orm";
import { z } from "zod";

import { ABANDONED_REFUSAL, failedAiTask } from "../../../core/ai-tasks/ai-task-lifecycle.ts";
import type { AiTaskRow } from "../../../core/ai-tasks/ai-task-state.ts";
import { SETTINGS_CHANGED, refusedAi } from "../../../core/contract/ai-contract.ts";
import type { AiRefused } from "../../../core/contract/ai-contract.ts";
import { VerifiedDigestSchema } from "../../../core/contract/ai-settings-contract.ts";
import type { VerifyResultSchema } from "../../../core/contract/ai-settings-contract.ts";
import { VERIFY_WAIT_MS } from "../../../core/contract/grok-bot-contract.ts";
import { pause } from "../../../core/contract/pause.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { evenIfOvertaken } from "../../../core/kernel/guards.ts";
import { parsedJson } from "../../../core/kernel/parsed-json.ts";
import { aiTasks } from "../../../core/schema/schema.ts";
import { stateOf } from "./ai-task-progress.ts";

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
  "bot-error",
]);

type BotRefusal = z.infer<typeof BotRefusalSchema>;

export type BotVerdict =
  | Extract<Verified, { readonly kind: "done" }>
  | Readonly<Pick<AiRefused, "kind" | "status"> & { reason: BotRefusal | "bot-busy" }>
  | { readonly kind: "send-timeout" }
  | { readonly kind: "rejected-answer" }
  | { readonly kind: typeof SETTINGS_CHANGED };

export function asVerified(verdict: BotVerdict): Verified {
  switch (verdict.kind) {
    case "done":
    case "refused":
      return verdict;
    case "send-timeout":
    case "rejected-answer":
      return refusedAi("timeout");
    case SETTINGS_CHANGED:
      return { kind: "refused", reason: SETTINGS_CHANGED, status: null };
    default:
      return verdict satisfies never;
  }
}

type VerifyStage = "waiting" | "answered" | "failed" | "timed-out";

function verifyStage(
  task: Readonly<Pick<AiTaskRow, "state" | "sentAt" | "answeredAt" | "deadline">>,
  { now, endsAt }: Readonly<{ now: number; endsAt: number }>,
): VerifyStage {
  const state = stateOf(task);

  switch (state) {
    case "unsent":
    case "sent":
      return now >= Math.min(endsAt, task.deadline) ? "timed-out" : "waiting";
    case "answered":
    case "applied":
      return "answered";
    case "reported":
    case "failed":
      return "failed";
    default:
      return state satisfies never;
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
  if (task.refusal === ABANDONED_REFUSAL) return { kind: SETTINGS_CHANGED };

  const parsed = BotRefusalSchema.safeParse(task.refusal);
  const reason = parsed.success ? parsed.data : "unreachable";

  return reason === "timeout" ? timeoutOf(task) : refusedAi(reason, task.status);
}

function answeredDigest(task: Readonly<Pick<AiTaskRow, "result">>): BotVerdict {
  const digest = parsedJson(VerifiedDigestSchema, task.result ?? "");

  return digest === null ? refusedAi("no-json") : { kind: "done", digest };
}

async function timedOut(db: Database, taskId: number): Promise<boolean> {
  const [failed] = await evenIfOvertaken(
    failedAiTask(db, taskId, { reason: "timeout", status: null }).returning(),
  );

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

  switch (stage) {
    case "answered":
      return answeredDigest(task);
    case "failed":
      return refusalOf(task);
    case "timed-out":
      return (await timedOut(db, taskId)) ? timeoutOf(task) : waitStep(db, context);
    case "waiting":
      await pause(VERIFY_POLL_MS, signal);

      return waitStep(db, context);
    default:
      return stage satisfies never;
  }
}

export function awaitVerifiedDigest(
  db: Database,
  { taskId, signal }: Readonly<{ taskId: number; signal: AbortSignal }>,
): Promise<BotVerdict> {
  return waitStep(db, { taskId, signal, endsAt: Date.now() + VERIFY_WAIT_MS });
}
