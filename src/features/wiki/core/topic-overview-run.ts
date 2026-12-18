import { and, eq, sql } from "drizzle-orm";
import type { SQL, SQLWrapper } from "drizzle-orm";
import type { SubqueryWithSelection } from "drizzle-orm/sqlite-core";

import type { BuiltFrom, OverviewFailure } from "../../../core/contract/topic-overview-contract.ts";
import { GROK_BOT_EXECUTOR } from "../../../core/kernel/ai-task-state.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { closeMatchingJobs } from "../../../core/kernel/job-close.ts";
import type { ClaimedTopicJob } from "../../../core/kernel/job-outcome.ts";
import { jobIsOpen } from "../../../core/kernel/job-rows.ts";
import { aiTasks, jobs, topicPages, topics } from "../../../core/kernel/schema.ts";
import { coverageGaps } from "./topic-coverage.ts";
import { openingOverview } from "./topic-departure.ts";
import { overviewContextField } from "./topic-overview-context.ts";

export function continuingOverview(db: Database, topicId: number, when: Readonly<SQLWrapper>) {
  return openingOverview(db, topicId, sql`${coverageGaps(topicId)} and ${when}`);
}

export function overviewJobsClosed(db: Database, topicId: number, when: Readonly<SQLWrapper>) {
  return closeMatchingJobs(db, sql`${eq(jobs.topicId, topicId)} and ${when}`);
}

export function overviewOpened(db: Database, topicId: number) {
  return db.update(topicPages).set({ failure: null }).where(eq(topicPages.topicId, topicId));
}

export function overviewRetried(db: Database, topicId: number, jobId: number) {
  return db
    .update(topicPages)
    .set({ failure: null })
    .where(and(eq(topicPages.topicId, topicId), jobIsOpen(jobId)));
}

export function overviewStored(
  db: Database,
  page: Readonly<{
    topicId: number;
    overview: string | null;
    revision: number;
    builtFrom: BuiltFrom;
  }>,
) {
  const stored = { ...page, failure: null, updatedAt: Date.now() };

  return db
    .insert(topicPages)
    .values(stored)
    .onConflictDoUpdate({ target: topicPages.topicId, set: stored });
}

export function overviewRemoved(db: Database, topicId: number, when: Readonly<SQLWrapper>) {
  return db.delete(topicPages).where(and(eq(topicPages.topicId, topicId), sql`${when}`));
}

type TopicIds = SubqueryWithSelection<{ topicId: SQL.Aliased<number> }, "failing">;

function failed(db: Database, topicIds: TopicIds, failure: OverviewFailure) {
  return db
    .insert(topicPages)
    .select(
      db
        .select({
          topicId: topicIds.topicId,
          overview: sql<null>`null`.as("overview"),
          revision: sql<number>`0`.as("revision"),
          builtFrom: sql<string>`'[]'`.as("built_from"),
          failure: sql<OverviewFailure>`${failure}`.as("failure"),
          updatedAt: sql<number>`${Date.now()}`.as("updated_at"),
        })
        .from(topicIds)
        .where(sql`1`),
    )
    .onConflictDoUpdate({ target: topicPages.topicId, set: { failure } });
}

export function overviewRefused(db: Database, topicId: number, failure: OverviewFailure) {
  const failing = db
    .select({ topicId: sql<number>`${topics.id}`.as("topic_id") })
    .from(topics)
    .where(eq(topics.id, topicId))
    .as("failing");

  return failed(db, failing, failure);
}

function ownedByJob(jobId: number) {
  return sql`exists (select 1 from ${aiTasks} where ${aiTasks.jobId} = ${jobId} and ${aiTasks.executor} = ${GROK_BOT_EXECUTOR})`;
}

export function overviewGaveUp(
  db: Database,
  { id, topicId }: Pick<ClaimedTopicJob, "id" | "topicId">,
) {
  const marked = markTopicOverviewFailed(db, id, "gave-up");

  const owned = db
    .select({ topicId: sql<number>`${topics.id}`.as("topic_id") })
    .from(topics)
    .where(and(eq(topics.id, topicId), sql`not ${ownedByJob(id)}`, coverageGaps(topicId)))
    .as("failing");

  return [failed(db, owned, "gave-up"), marked];
}

function markTopicOverviewFailed(db: Database, jobId: number, failure: OverviewFailure) {
  const sent = db
    .select({ topicId: sql<number>`${topics.id}`.as("topic_id") })
    .from(aiTasks)
    .innerJoin(topics, sql`${topics.id} = ${overviewContextField("topicId")}`)
    .where(
      sql`${aiTasks.id} = (select max(latest.id) from ${aiTasks} as latest where latest.job_id = ${jobId} and latest.executor = ${GROK_BOT_EXECUTOR} and latest.kind = 'topic_overview') and not exists (select 1 from ${topicPages} where ${topicPages.topicId} = ${topics.id} and ${topicPages.revision} > ${overviewContextField("revision")}) and ${coverageGaps(topics.id)}`,
    )
    .as("failing");

  return failed(db, sent, failure);
}
