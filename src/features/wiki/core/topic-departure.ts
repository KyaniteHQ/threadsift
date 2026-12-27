import { and, eq, or, sql } from "drizzle-orm";
import type { SQL, SQLWrapper } from "drizzle-orm";

import type { JobPorts } from "../../../core/jobs/job-outcome.ts";
import { enqueueRows, openingTopicJob } from "../../../core/jobs/job-rows.ts";
import type { OpenedJobs } from "../../../core/jobs/job-rows.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { bestEffort } from "../../../core/kernel/failure-log.ts";
import { providerSet } from "../../../core/kernel/provider-saved.ts";
import type { Change } from "../../../core/library-hold/change.ts";
import { jobOpen } from "../../../core/schema/job-tables.ts";
import { items, jobs, topics } from "../../../core/schema/schema.ts";
import {
  hasBuiltItem,
  hasUncoveredBeside,
  coverageGaps,
  removedItemIds,
} from "./topic-coverage.ts";
import { overviewOpened, overviewOutdated, overviewRemoved } from "./topic-overview-lifecycle.ts";

export function topicOf(itemId: number) {
  return sql`(select member.topic_id from ${items} as member where member.id = ${itemId})`;
}

export function openingOverview(
  db: Database,
  topicId: number | Readonly<SQLWrapper>,
  when: Readonly<SQLWrapper> = sql`1`,
) {
  return openingTopicJob(db, {
    kind: "topic_overview",
    now: Date.now(),
    where: sql`${topics.id} = ${topicId} and ${providerSet()} and ${when}`,
  });
}

export function restoredOverviews(db: Database) {
  return openingOverview(db, topics.id, coverageGaps(topics.id));
}

export function departingOverview(
  db: Database,
  itemId: number,
  nextTopic: SQL,
): Change<OpenedJobs> {
  const topic = topicOf(itemId);
  const leaving = sql`${topic} is not ${nextTopic}`;
  const emptied = sql`not exists (select 1 from ${items} as member where member.topic_id = ${topic} and member.id <> ${itemId})`;
  const outdated = sql`(${hasBuiltItem(topic, itemId)} or exists (${removedItemIds(topic)}))`;
  const opening = openingOverview(db, topic, sql`${leaving} and ${outdated}`);
  const before = [
    overviewRemoved(db, topic, sql`${leaving} and ${emptied}`),
    overviewOpened(
      db,
      topic,
      sql`${leaving} and not ${outdated} and not ${hasUncoveredBeside(topic, itemId)}`,
    ),
    overviewOutdated(db, topic, sql`${leaving} and ${outdated}`),
    opening,
  ];

  return { before, writes: [], read: (resultOf) => resultOf(opening) };
}

export async function enqueueOverviewsOf(ports: JobPorts, itemId: number): Promise<void> {
  await bestEffort({ event: "jobs-not-queued", fields: { itemId } }, async () => {
    const rows = await ports.db
      .select({ id: jobs.id })
      .from(jobs)
      .where(
        and(
          eq(jobs.kind, "topic_overview"),
          jobOpen(),
          or(eq(jobs.topicId, topicOf(itemId)), hasBuiltItem(jobs.topicId, itemId)),
        ),
      );

    await enqueueRows(ports, rows);
  });
}
