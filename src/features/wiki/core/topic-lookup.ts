import { and, eq } from "drizzle-orm";

import { catalogKey } from "../../../core/contract/catalog-key.ts";
import { citedIds } from "../../../core/contract/topic-overview-contract.ts";
import { topicKeyOfSegment } from "../../../core/contract/topic-path.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { digests, items, topics } from "../../../core/kernel/schema.ts";
import { among } from "../../../core/kernel/sql-expressions.ts";
import type { Side } from "./merge-unit.ts";
import { survivorOf } from "./pins.ts";

export async function topicOfKey(db: Database, text: string): Promise<Side | null> {
  const key = catalogKey(topicKeyOfSegment(text));

  if (key === "") return null;

  const [topic] = await db
    .select({ id: topics.id, key: topics.key, name: topics.name })
    .from(topics)
    .where(eq(topics.key, key));

  if (topic !== undefined) return topic;

  return survivorOf(db, "topic-merge", key);
}

interface Cited {
  readonly id: number;
  readonly title: string;
}

export function citedTitles(
  db: Database,
  topicId: number,
  text: string | null,
): Promise<Array<Cited>> {
  const ids = text === null ? [] : citedIds(text);

  if (ids.length === 0) return Promise.resolve([]);

  return db
    .select({ id: items.id, title: digests.title })
    .from(items)
    .innerJoin(digests, eq(digests.itemId, items.id))
    .where(and(eq(items.topicId, topicId), among(items.id, ids)));
}
