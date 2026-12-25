import { and, inArray, isNotNull, isNull, lt, ne, or, sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";

import { MERGE_KINDS, WEEKLY_TASK } from "../contract/proposal-contract.ts";
import { DAY_MS } from "../contract/time-units.ts";
import { aiTasks } from "../schema/schema.ts";

export const GROK_BOT_EXECUTOR = "grok-bot";

export type AiTaskRow = typeof aiTasks.$inferSelect;

const ABANDONED_AFTER_MS = DAY_MS;

const KEEPS_ANSWER_UNLESS = new Set<string>(["stale", "no-json"]);

export const TEXT_DROPPED = { inputs: "" } as const;

const NAME_LIST_TASKS: ReadonlyArray<string> = MERGE_KINDS.map((kind) => WEEKLY_TASK[kind]);

export const ENDED_TEXT = {
  ...TEXT_DROPPED,
  context: sql`case when ${inArray(aiTasks.kind, NAME_LIST_TASKS)} then null else ${aiTasks.context} end`,
} as const;

export const RUNNING = sql`${aiTasks.state} = 'running'`;

export const REPORTED = sql`${aiTasks.state} = 'reported'`;

export const OPEN = sql`${aiTasks.state} in ('running', 'reported')`;

export const ANSWERED = isNotNull(aiTasks.answeredAt);

export const UNANSWERED = sql`${RUNNING} and ${aiTasks.answeredAt} is null`;

export const LEFTOVER_TEXT = sql`${aiTasks.inputs} <> '' and not (${aiTasks.executor} = ${GROK_BOT_EXECUTOR} and ${UNANSWERED})`;

export function answeredOrClosed(taskId: number) {
  return sql`exists (select 1 from ${aiTasks} where ${aiTasks.id} = ${taskId} and not (${UNANSWERED}))`;
}

export function mayFail(reason: string): SQL | undefined {
  return KEEPS_ANSWER_UNLESS.has(reason) ? undefined : isNull(aiTasks.answeredAt);
}

export function mayExpire(now: number): SQL | undefined {
  return or(
    and(
      lt(aiTasks.deadline, now),
      isNull(aiTasks.answeredAt),
      or(isNull(aiTasks.jobId), ne(aiTasks.executor, GROK_BOT_EXECUTOR)),
    ),
    lt(aiTasks.deadline, now - ABANDONED_AFTER_MS),
  );
}
