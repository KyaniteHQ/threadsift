import { and, eq, isNotNull, sql } from "drizzle-orm";
import type { SQL, SQLWrapper } from "drizzle-orm";

import type { Database } from "../../../core/kernel/database.ts";
import { logFailure } from "../../../core/kernel/failure-log.ts";
import type { JobPorts } from "../../../core/kernel/job-outcome.ts";
import { enqueueRows, openedRows, opening } from "../../../core/kernel/job-rows.ts";
import { jobOpen } from "../../../core/kernel/job-tables.ts";
import { providerSet } from "../../../core/kernel/provider-saved.ts";
import { items, jobs, topicPages } from "../../../core/kernel/schema.ts";
import {
  hasBuiltItem,
  coverageGaps,
  openOverviewJob,
  overviewOwner,
  removedItemIds,
} from "./topic-coverage.ts";

function topicOf(itemId: number) {
  return sql`(select member.topic_id from ${items} as member where member.id = ${itemId})`;
}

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

export function restoredOverviews(db: Database) {
  return openingOverview(db, overviewOwner(items.topicId), coverageGaps(items.topicId));
}

export function departingOverview(db: Database, itemId: number, nextTopic: SQL) {
  const topic = topicOf(itemId);
  const leaving = sql`${topic} is not ${nextTopic}`;
  const remaining = overviewOwner(topic, sql`member.id <> ${itemId}`);
  const pageLeft = and(eq(topicPages.topicId, topic), leaving);

  return [
    db.delete(topicPages).where(and(pageLeft, sql`${remaining} is null`)),
    db
      .update(topicPages)
      .set({ overview: null, revision: sql`${topicPages.revision} + 1` })
      .where(and(pageLeft, isNotNull(topicPages.overview))),
    openingOverview(
      db,
      remaining,
      sql`${leaving} and (${hasBuiltItem(topic, itemId)} or exists (${removedItemIds(topic)})) and ${openOverviewJob(topic, itemId)} is null`,
    ),
  ] as const;
}

export function departedJobRows(
  results: ReadonlyArray<unknown>,
  departure: ReadonlyArray<unknown>,
) {
  return openedRows(results, departure.length - 1, 1);
}

export async function enqueueDepartedOverviews(ports: JobPorts, itemId: number): Promise<void> {
  try {
    const rows = await ports.db
      .select({ id: jobs.id })
      .from(jobs)
      .where(
        and(
          eq(jobs.kind, "topic_overview"),
          jobOpen(),
          sql`${jobs.topicId} is not ${topicOf(itemId)}`,
          hasBuiltItem(jobs.topicId, itemId),
        ),
      );
    await enqueueRows(ports, rows);
  } catch (error) {
    logFailure("jobs-not-queued", { itemId }, error);
  }
}
