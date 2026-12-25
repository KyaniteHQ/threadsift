import { isNotNull, sql } from "drizzle-orm";
import type { SQL, SQLWrapper } from "drizzle-orm";

import { aiTasks } from "../schema/schema.ts";

export const GROK_BOT_EXECUTOR = "grok-bot";

export type AiTaskRow = typeof aiTasks.$inferSelect;

const REFUSALS_BEFORE_RESEND = 2;

export const TEXT_DROPPED = { inputs: "" } as const;

export const RUNNING = sql`${aiTasks.state} = 'running'`;

export const REPORTED = sql`${aiTasks.state} = 'reported'`;

export const OPEN = sql`${aiTasks.state} in ('running', 'reported')`;

export const ANSWERED = isNotNull(aiTasks.answeredAt);

export const UNANSWERED = sql`${RUNNING} and ${aiTasks.answeredAt} is null`;

export const NOT_SENT = sql`${aiTasks.sentAt} is null`;

export const UNSENT = sql`${UNANSWERED} and ${NOT_SENT}`;

export const LEFTOVER_TEXT = sql`${aiTasks.inputs} <> '' and not (${aiTasks.executor} = ${GROK_BOT_EXECUTOR} and ${UNANSWERED})`;

export function answeredOrClosed(taskId: number) {
  return sql`exists (select 1 from ${aiTasks} where ${aiTasks.id} = ${taskId} and not (${UNANSWERED}))`;
}

export function resendDue(refusals: Readonly<SQLWrapper>): SQL {
  return sql`${refusals} >= ${REFUSALS_BEFORE_RESEND}`;
}
