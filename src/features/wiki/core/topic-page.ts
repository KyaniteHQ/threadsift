import { count, eq, sql } from "drizzle-orm";
import type { BatchResponse } from "drizzle-orm/batch";

import type { SavedPosition } from "../../../core/contract/item-cursor.ts";
import { topicColor } from "../../../core/contract/topic-color.ts";
import { overviewState } from "../../../core/contract/topic-overview-contract.ts";
import type { Overview, TopicPage } from "../../../core/contract/topic-overview-contract.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { providerSet } from "../../../core/kernel/provider-saved.ts";
import { digests, items, topicPages } from "../../../core/schema/schema.ts";
import { shownDisagreementRows, shownDisagreements } from "./known-disagreements.ts";
import { hasOpenOverview, notBuiltFrom } from "./topic-coverage.ts";
import type { TopicRef } from "./topic-coverage.ts";
import { topicItemRows, topicItems } from "./topic-items.ts";
import { citedTitles, namedTopic, topicRow } from "./topic-lookup.ts";

function overviewReads(db: Database, topicId: TopicRef) {
  return [
    db
      .select({ overview: topicPages.overview, failure: topicPages.failure })
      .from(topicPages)
      .where(sql`${topicPages.topicId} = ${topicId}`),
    db
      .select({
        total: count(),
        built: sql<number>`coalesce(sum(case when not (${notBuiltFrom(topicId, sql`${items.id}`, sql`${digests.id}`)}) then 1 else 0 end), 0)`,
      })
      .from(items)
      .innerJoin(digests, eq(digests.itemId, items.id))
      .where(sql`${items.topicId} = ${topicId}`),
    db
      .select({
        pending: sql<number>`${hasOpenOverview(topicId)}`,
        provider: sql<number>`${providerSet()}`,
      })
      .from(sql`(select 1)`),
  ] as const;
}

type OverviewRows = BatchResponse<ReturnType<typeof overviewReads>>;

interface TopicOverviewRead {
  readonly overview: Overview;
  readonly total: number;
}

async function overviewOf(
  db: Database,
  topicId: number,
  [[page], [counts], [flags]]: Readonly<OverviewRows>,
): Promise<TopicOverviewRead> {
  const failure = page?.failure ?? null;
  const text = page?.overview ?? null;
  const cited = await citedTitles(db, topicId, text);

  return {
    total: counts?.total ?? 0,
    overview: {
      state: overviewState({ open: flags?.pending === 1, failure }),
      text,
      cited,
      builtFrom: counts?.built ?? 0,
      provider: flags?.provider === 1,
    },
  };
}

export async function readTopicOverview(db: Database, topicId: number): Promise<TopicOverviewRead> {
  return overviewOf(db, topicId, await db.batch(overviewReads(db, topicId)));
}

export async function readTopicPage(
  db: Database,
  keyText: string,
  cursor: Readonly<SavedPosition> | null,
): Promise<TopicPage | undefined> {
  const named = namedTopic(keyText);

  if (named === null) return undefined;

  const [[topic], rows, pairs, ...overviewRows] = await db.batch([
    topicRow(db, named),
    topicItemRows(db, named, cursor),
    shownDisagreementRows(db, named),
    ...overviewReads(db, named),
  ]);

  if (topic === undefined) return undefined;

  const page = topicItems(rows);
  const { overview, total } = await overviewOf(db, topic.id, overviewRows);

  return {
    topic: {
      key: topic.key,
      name: topic.name,
      color: topicColor(topic.id),
      itemCount: total,
    },
    overview,
    disagreements: shownDisagreements(pairs),
    items: page.items,
    next: page.next,
  };
}
