import { count, sql } from "drizzle-orm";
import type { BatchResponse } from "drizzle-orm/batch";

import type { SavedPosition } from "../../../core/contract/item-cursor.ts";
import { topicColor } from "../../../core/contract/topic-color.ts";
import { overviewState } from "../../../core/contract/topic-overview-contract.ts";
import type {
  BuiltFrom,
  Overview,
  TopicPage,
} from "../../../core/contract/topic-overview-contract.ts";
import { digestOn } from "../../../core/digest-state/digest-stored.ts";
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
      .select({
        overview: topicPages.overview,
        builtFrom: topicPages.builtFrom,
        failure: topicPages.failure,
      })
      .from(topicPages)
      .where(sql`${topicPages.topicId} = ${topicId}`),
    db
      .select({
        total: count(),
        built: sql<number>`coalesce(sum(case when not (${notBuiltFrom(topicId, sql`${items.id}`, sql`${digests.id}`)}) then 1 else 0 end), 0)`,
      })
      .from(items)
      .innerJoin(digests, digestOn("current"))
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
  readonly builtFrom: BuiltFrom;
}

async function overviewOf(
  db: Database,
  topicId: number,
  [[page], [counts], [flags]]: Readonly<OverviewRows>,
): Promise<TopicOverviewRead> {
  const failure = page?.failure ?? null;
  const text = page?.overview ?? null;
  const cited = await citedTitles(db, topicId, text, "current");

  return {
    total: counts?.total ?? 0,
    builtFrom: text === null ? [] : (page?.builtFrom ?? []),
    overview: {
      state: overviewState({ open: flags?.pending === 1, failure }),
      text,
      cited,
      builtFrom: counts?.built ?? 0,
      provider: flags?.provider === 1,
      failure,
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
  const { overview, total, builtFrom } = await overviewOf(db, topic.id, overviewRows);
  const built = new Map(builtFrom.map(({ item, digest }) => [item, digest]));

  return {
    topic: {
      key: topic.key,
      name: topic.name,
      color: topicColor(topic.id),
      itemCount: total,
    },
    overview,
    disagreements: shownDisagreements(pairs),
    items: page.items.map(({ digest, ...item }) => ({
      ...item,
      inOverview: built.get(item.id) === digest,
    })),
    next: page.next,
  };
}
