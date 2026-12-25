import { count, eq, sql } from "drizzle-orm";

import type { SavedPosition } from "../../../core/contract/item-cursor.ts";
import { topicColor } from "../../../core/contract/topic-color.ts";
import { overviewState } from "../../../core/contract/topic-overview-contract.ts";
import type {
  BuiltFrom,
  Overview,
  TopicPage,
} from "../../../core/contract/topic-overview-contract.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { providerSet } from "../../../core/kernel/provider-saved.ts";
import { digests, items, topicPages } from "../../../core/schema/schema.ts";
import { readDisagreements } from "./known-disagreements.ts";
import { hasOpenOverview, notBuiltFrom } from "./topic-coverage.ts";
import { topicItems } from "./topic-items.ts";
import { citedTitles, topicOfKey } from "./topic-lookup.ts";

function overviewReads(db: Database, topicId: number) {
  return db.batch([
    db
      .select({
        overview: topicPages.overview,
        builtFrom: topicPages.builtFrom,
        failure: topicPages.failure,
      })
      .from(topicPages)
      .where(eq(topicPages.topicId, topicId)),
    db
      .select({
        total: count(),
        built: sql<number>`coalesce(sum(case when not (${notBuiltFrom(topicId, sql`${items.id}`, sql`${digests.id}`)}) then 1 else 0 end), 0)`,
      })
      .from(items)
      .innerJoin(digests, eq(digests.itemId, items.id))
      .where(eq(items.topicId, topicId)),
    db
      .select({
        pending: sql<number>`${hasOpenOverview(topicId)}`,
        provider: sql<number>`${providerSet()}`,
      })
      .from(sql`(select 1)`),
  ]);
}

interface TopicOverviewRead {
  readonly overview: Overview;
  readonly total: number;
  readonly builtFrom: BuiltFrom;
}

export async function readTopicOverview(db: Database, topicId: number): Promise<TopicOverviewRead> {
  const [[page], [counts], [flags]] = await overviewReads(db, topicId);
  const failure = page?.failure ?? null;
  const text = page?.overview ?? null;
  const cited = await citedTitles(db, topicId, text);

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

export async function readTopicPage(
  db: Database,
  keyText: string,
  cursor: Readonly<SavedPosition> | null,
): Promise<TopicPage | undefined> {
  const topic = await topicOfKey(db, keyText);

  if (topic === null) return undefined;

  const [page, { overview, total, builtFrom }, disagreements] = await Promise.all([
    topicItems(db, topic.id, cursor),
    readTopicOverview(db, topic.id),
    readDisagreements(db, topic.id),
  ]);

  const built = new Map(builtFrom.map(({ item, digest }) => [item, digest]));

  return {
    topic: {
      key: topic.key,
      name: topic.name,
      color: topicColor(topic.id),
      itemCount: total,
    },
    overview,
    disagreements,
    items: page.items.map(({ digest, ...item }) => ({
      ...item,
      inOverview: built.get(item.id) === digest,
    })),
    next: page.next,
  };
}
