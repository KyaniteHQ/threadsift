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

export function endedResult(result: string | typeof aiTasks.result) {
  return sql`case when ${inArray(aiTasks.kind, ACROSS_ITEMS)} then null else ${result} end`;
}

const LEFTOVER_INPUTS = sql`(${aiTasks.inputs} <> '' and not (${aiTasks.executor} = ${GROK_BOT_EXECUTOR} and ${UNANSWERED}))`;

export const LEFTOVER_TEXT = sql`(${LEFTOVER_INPUTS} or (${ENDED} and ((${LISTS_ITEMS} and ${aiTasks.context} is not null) or ${HOLDS_OVERVIEW} or (${inArray(aiTasks.kind, ACROSS_ITEMS)} and ${aiTasks.result} is not null))))`;

export const LEFTOVER_DROPPED = {
  ...TEXT_DROPPED,
  context: sql`case when ${ENDED} then ${ENDED_CONTEXT} else ${aiTasks.context} end`,
  result: sql`case when ${ENDED} then ${endedResult(aiTasks.result)} else ${aiTasks.result} end`,
};

export function readsItem(itemId: number): SQL {
  return sql`(${OPEN} and case when json_valid(${aiTasks.context}) then exists (select 1 from json_tree(${aiTasks.context}) as named where named.key in ('id', 'item') and named.atom = ${itemId} and json_type(${aiTasks.context}, named.path || '.digest') is not null) else 0 end)`;
}

export function answeredOrClosed(taskId: number) {
  return sql`exists (select 1 from ${aiTasks} where ${aiTasks.id} = ${taskId} and not (${UNANSWERED}))`;
}

export function resendDue(refusals: Readonly<SQLWrapper>): SQL {
  return sql`${refusals} >= ${REFUSALS_BEFORE_RESEND}`;
}
