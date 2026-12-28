import { isNotNull, sql } from "drizzle-orm";
import type { SQL, SQLWrapper } from "drizzle-orm";

import type { JobKind } from "../contract/job-contract.ts";
import { WEEKLY_TASK } from "../contract/proposal-contract.ts";
import { inArray } from "../kernel/sql-expressions.ts";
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

const OVERVIEW_TASK: JobKind = "topic_overview";

const WEEKLY_KINDS = [
  WEEKLY_TASK["tag-merge"],
  WEEKLY_TASK["topic-merge"],
  WEEKLY_TASK["items-disagree"],
] as const satisfies ReadonlyArray<JobKind>;

const RELATED_TASK: JobKind = "related_pick";

const ACROSS_ITEMS = [
  OVERVIEW_TASK,
  RELATED_TASK,
  WEEKLY_TASK["items-disagree"],
] as const satisfies ReadonlyArray<JobKind>;

const LISTS_ITEMS = inArray(aiTasks.kind, WEEKLY_KINDS);

const HOLDS_OVERVIEW = sql`(${aiTasks.kind} = ${OVERVIEW_TASK} and case when json_valid(${aiTasks.context}) then json_type(${aiTasks.context}, '$.current') = 'text' else 0 end)`;

export const ENDED = sql`${aiTasks.state} in ('done', 'failed')`;

export const ENDED_CONTEXT = sql`case when ${LISTS_ITEMS} then null when ${HOLDS_OVERVIEW} then json_set(${aiTasks.context}, '$.current', null) else ${aiTasks.context} end`;

export function endedResult(result: string) {
  return sql`case when ${inArray(aiTasks.kind, ACROSS_ITEMS)} then null else ${result} end`;
}

export function readsItem(itemId: number): SQL {
  return sql`(${OPEN} and case when json_valid(${aiTasks.context}) then exists (select 1 from json_tree(${aiTasks.context}) as named where named.key in ('id', 'item') and named.atom = ${itemId} and json_type(${aiTasks.context}, named.path || '.digest') is not null) else 0 end)`;
}

export function answeredOrClosed(taskId: number) {
  return sql`exists (select 1 from ${aiTasks} where ${aiTasks.id} = ${taskId} and not (${UNANSWERED}))`;
}

export function resendDue(refusals: Readonly<SQLWrapper>): SQL {
  return sql`${refusals} >= ${REFUSALS_BEFORE_RESEND}`;
}
