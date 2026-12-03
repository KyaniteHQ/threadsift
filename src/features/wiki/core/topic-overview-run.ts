import { type SQL, type SQLWrapper, and, eq, isNotNull, notExists, sql } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import { type SubqueryWithSelection, alias } from "drizzle-orm/sqlite-core";

import type { BuiltFrom, OverviewFailure } from "../../../core/contract/topic-overview-contract.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { closeMatchingJobs } from "../../../core/kernel/job-close.ts";
import type { ClaimedJob } from "../../../core/kernel/job-outcome.ts";
import { jobIsOpen, opening } from "../../../core/kernel/job-rows.ts";
import { jobIs, jobOpen } from "../../../core/kernel/job-tables.ts";
import { providerSet } from "../../../core/kernel/provider-saved.ts";
import { aiTasks, items, jobs, topicPages, topics } from "../../../core/kernel/schema.ts";
import { coverageGaps, hasBuiltItem, openOverviewJob, removedItemIds } from "./topic-coverage.ts";
import { overviewContextField } from "./topic-overview-context.ts";

export function openingOverview(
  db: Database,
  itemId: number | Readonly<SQLWrapper>,
  when: SQL = sql`1`,
) {
  return opening(db, {
    kind: "topic_overview",
    address: sql`${items.originalUrl}`,
    now: Date.now(),
    where: and(eq(items.id, itemId), isNotNull(items.topicId), providerSet(), when) ?? sql`0`,
    topicId: sql`${items.topicId}`,
  });
}

export function departingOverview(db: Database, itemId: number, nextKey?: string) {
  const topic = sql`(select member.topic_id from ${items} as member where member.id = ${itemId})`;
  const leaving =
    nextKey === undefined
      ? sql`1`
      : sql`${topic} <> (select id from ${topics} where key = ${nextKey})`;
  const remaining = sql`(select min(member.id) from ${items} as member where member.topic_id = ${topic} and member.id <> ${itemId})`;
  return [
    db
      .delete(topicPages)
      .where(and(eq(topicPages.topicId, topic), leaving, sql`${remaining} is null`)),
    openingOverview(
      db,
      remaining,
      sql`${leaving} and (${hasBuiltItem(topic, itemId)} or exists (${removedItemIds(topic)})) and ${openOverviewJob(topic, nextKey === undefined ? itemId : undefined)} is null`,
    ),
  ] as const;
}

export function continuingOverview(db: Database, topicId: number, when: Readonly<SQLWrapper>) {
  return opening(db, {
    kind: "topic_overview",
    address: sql`${items.originalUrl}`,
    now: Date.now(),
    where:
      and(
        sql`${items.id} = (select min(member.id) from ${items} as member where member.topic_id = ${topicId})`,
        providerSet(),
        coverageGaps(topicId),
        when,
      ) ?? sql`0`,
    topicId,
  });
}

const heldOverview = alias(jobs, "held_overview");

export function overviewJobsFollow(
  db: Database,
  { loser, survivor }: Readonly<{ loser: number; survivor: number }>,
  when: Readonly<SQLWrapper>,
): readonly BatchItem<"sqlite">[] {
  const survivorHeld = db
    .select({ id: heldOverview.id })
    .from(heldOverview)
    .where(
      and(
        eq(heldOverview.itemId, jobs.itemId),
        eq(heldOverview.kind, "topic_overview"),
        jobOpen(heldOverview.state),
        eq(heldOverview.topicId, survivor),
      ),
    );

  const ofLoser = and(eq(jobs.kind, "topic_overview"), eq(jobs.topicId, loser), when);

  return [
    ...closeMatchingJobs(db, and(ofLoser, jobIs("running")) ?? sql`0`),
    db
      .update(jobs)
      .set({ topicId: survivor })
      .where(and(ofLoser, jobIs("queued"), notExists(survivorHeld))),
  ];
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
  return sql`exists (select 1 from ${aiTasks} where ${aiTasks.jobId} = ${jobId})`;
}

export function overviewGaveUp(
  db: Database,
  { id, topicId }: Readonly<Pick<ClaimedJob, "id" | "topicId">>,
) {
  const marked = markTopicOverviewFailed(db, id, "gave-up");

  if (topicId === null) return [marked];

  const owned = db
    .select({ topicId: sql<number>`${topics.id}`.as("topic_id") })
    .from(topics)
    .where(and(eq(topics.id, topicId), sql`not ${ownedByJob(id)}`))
    .as("failing");

  return [failed(db, owned, "gave-up"), marked];
}

function markTopicOverviewFailed(db: Database, jobId: number, failure: OverviewFailure) {
  const sent = db
    .select({ topicId: sql<number>`${topics.id}`.as("topic_id") })
    .from(aiTasks)
    .innerJoin(topics, sql`${topics.id} = ${overviewContextField("topicId")}`)
    .where(
      sql`${aiTasks.id} = (select max(latest.id) from ${aiTasks} as latest where latest.job_id = ${jobId} and latest.kind = 'topic_overview') and not exists (select 1 from ${topicPages} where ${topicPages.topicId} = ${topics.id} and ${topicPages.revision} > ${overviewContextField("revision")})`,
    )
    .as("failing");

  return failed(db, sent, failure);
}
