import { and, eq, ne, or, sql } from "drizzle-orm";
import type { SQL, SQLWrapper } from "drizzle-orm";

import {
  GROK_BOT_EXECUTOR,
  RUNNING,
  ANSWERED,
  UNANSWERED,
} from "../../../core/ai-tasks/ai-task-state.ts";
import type { AiTaskRow } from "../../../core/ai-tasks/ai-task-state.ts";
import { DATABASE_NOW } from "../../../core/kernel/sql-expressions.ts";
import { aiTasks } from "../../../core/schema/schema.ts";

type BotTaskState = "unsent" | "sent" | "answered" | "reported" | "applied" | "failed";

export type BotStep = "start" | "charge" | "apply" | "expire" | "resend" | "wait";

const REFUSALS_BEFORE_RESEND = 2;

export function stateOf(
  task: Readonly<Pick<AiTaskRow, "state" | "sentAt" | "answeredAt">>,
): BotTaskState {
  switch (task.state) {
    case "done":
      return "applied";
    case "failed":
      return "failed";
    case "reported":
      return "reported";
    case "running":
      if (task.answeredAt !== null) return "answered";

      return task.sentAt === null ? "unsent" : "sent";
    default: {
      const exhaustive: never = task.state;

      return exhaustive;
    }
  }
}

export function isRunning(task: Readonly<Pick<AiTaskRow, "state">>): boolean {
  return task.state === "running";
}

export function awaitsAnswer(
  task: Readonly<Pick<AiTaskRow, "state" | "sentAt" | "answeredAt" | "deadline">>,
  now: number,
): boolean {
  const state = stateOf(task);

  return (state === "unsent" || state === "sent") && task.deadline > now;
}

export function awaitsAnswerBy(by: Readonly<SQLWrapper> | number): SQL {
  return sql`${UNANSWERED} and ${aiTasks.deadline} > ${by}`;
}

export const NOT_SENT = sql`${aiTasks.sentAt} is null`;

export const UNSENT = sql`${UNANSWERED} and ${NOT_SENT}`;

function refusedAs(refusal: string): SQL {
  return sql`${aiTasks.state} = 'failed' and ${aiTasks.refusal} = ${refusal}`;
}

export const TIMED_OUT = refusedAs("timeout");

export function openTask(taskId: number) {
  return and(eq(aiTasks.id, taskId), UNANSWERED);
}

export function aiTaskRunning(taskId: number) {
  return sql`exists (select 1 from ${aiTasks} where ${aiTasks.id} = ${taskId} and ${RUNNING})`;
}

export function acceptsAnswer(task: Readonly<Pick<AiTaskRow, "id" | "callbackHash">>) {
  return sql`exists (select 1 from ${aiTasks} where ${aiTasks.id} = ${task.id} and ${aiTasks.callbackHash} = ${task.callbackHash} and ${awaitsAnswerBy(DATABASE_NOW)})`;
}

export function resendDue(refusals: Readonly<SQLWrapper>): SQL {
  return sql`${refusals} >= ${REFUSALS_BEFORE_RESEND}`;
}

export function resendRequested(taskId: number, now: number) {
  return sql`exists (select 1 from ${aiTasks} where ${aiTasks.id} = ${taskId} and ${UNANSWERED} and ${aiTasks.deadline} = ${now} and ${resendDue(aiTasks.answerRefusals)})`;
}

export function mayComplete(): SQL | undefined {
  return or(ne(aiTasks.executor, GROK_BOT_EXECUTOR), ANSWERED);
}

export function stepOf(
  task: Readonly<Pick<AiTaskRow, "state" | "sentAt" | "answeredAt" | "deadline">> | null,
  now: number,
): BotStep {
  if (task === null) return "start";

  const state = stateOf(task);

  switch (state) {
    case "applied":
    case "failed":
      return "start";
    case "reported":
      return "charge";
    case "answered":
      return "apply";
    case "unsent":
    case "sent":
      if (task.deadline <= now) return "expire";

      return state === "unsent" ? "resend" : "wait";
    default: {
      const exhaustive: never = state;

      return exhaustive;
    }
  }
}
