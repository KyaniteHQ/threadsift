import { and, sql } from "drizzle-orm";
import type { SQL, SQLWrapper } from "drizzle-orm";

import { catalogKey } from "../../../core/contract/catalog-key.ts";
import type { MergeKind } from "../../../core/contract/proposal-contract.ts";
import { topicKeyOfSegment } from "../../../core/contract/topic-path.ts";
import { digestOn } from "../../../core/digest-state/digest-stored.ts";
import type { DigestRule } from "../../../core/digest-state/digest-stored.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { digests, items, pins, topicPages, topics } from "../../../core/schema/schema.ts";
import type { Side } from "./merge-unit.ts";

const TOPIC_MERGE = "topic-merge" satisfies MergeKind;

export function namedTopic(text: string): SQL | null {
  const key = catalogKey(topicKeyOfSegment(text));

  return key === ""
    ? null
    : sql`coalesce((select ${topics.id} from ${topics} where ${topics.key} = ${key}), (select ${pins.intoTopicId} from ${pins} where ${pins.kind} = ${TOPIC_MERGE} and ${pins.fromKey} = ${key}))`;
}

export function topicRow(db: Database, topicId: Readonly<SQLWrapper>) {
  return db
    .select({ id: topics.id, key: topics.key, name: topics.name })
    .from(topics)
    .where(sql`${topics.id} = ${topicId}`);
}

export async function topicOfKey(db: Database, text: string): Promise<Side | null> {
  const named = namedTopic(text);

  if (named === null) return null;

  const [topic] = await topicRow(db, named);

  return topic ?? null;
}

export function citedTitles(
  db: Database,
  topicId: number | Readonly<SQLWrapper>,
  rule: DigestRule,
) {
  return db
    .select({ id: items.id, title: digests.title })
    .from(items)
    .innerJoin(digests, digestOn(rule))
    .where(
      and(
        sql`${items.topicId} = ${topicId}`,
        sql`exists (select 1 from ${topicPages} where ${topicPages.topicId} = ${topicId} and instr(${topicPages.overview}, '[' || ${items.id} || ']') > 0)`,
      ),
    );
}
