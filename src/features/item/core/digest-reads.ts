import { asc, eq } from "drizzle-orm";

import { digestOn, ITEM_TAG_ORDER } from "../../../core/digest-state/digest-stored.ts";
import { openItemJob } from "../../../core/jobs/job-rows.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { itemTitle } from "../../../core/kernel/item-title.ts";
import { among } from "../../../core/kernel/sql-expressions.ts";
import { digests, items, relatedItems, itemTags, tags } from "../../../core/schema/schema.ts";

export function digestRows(db: Database, itemId: number) {
  return db
    .select({
      summary: digests.summary,
      keyPoints: digests.keyPoints,
      commentsRead: digests.commentsRead,
    })
    .from(digests)
    .innerJoin(items, digestOn("current"))
    .where(eq(digests.itemId, itemId));
}

export function relatedRows(db: Database, itemId: number) {
  return db
    .select({
      id: items.id,
      title: itemTitle(),
      source: items.source,
      reason: relatedItems.reason,
    })
    .from(relatedItems)
    .innerJoin(items, eq(items.id, relatedItems.relatedId))
    .leftJoin(digests, digestOn("current"))
    .where(eq(relatedItems.itemId, itemId))
    .orderBy(asc(relatedItems.position));
}

export function relatedOfItems(db: Database, itemIds: ReadonlyArray<number>) {
  return db
    .select({
      itemId: relatedItems.itemId,
      id: items.id,
      title: itemTitle(),
      reason: relatedItems.reason,
    })
    .from(relatedItems)
    .innerJoin(items, eq(items.id, relatedItems.relatedId))
    .leftJoin(digests, digestOn("stored"))
    .where(among(relatedItems.itemId, itemIds))
    .orderBy(asc(relatedItems.itemId), asc(relatedItems.position));
}

export function openRelatedPick(db: Database, itemId: number) {
  return openItemJob(db, "related_pick", itemId);
}

export async function relatedPickPending(
  db: Database,
  itemId: number,
): Promise<boolean | undefined> {
  const [[item], open] = await db.batch([
    db.select({ id: items.id }).from(items).where(eq(items.id, itemId)),
    openRelatedPick(db, itemId),
  ] as const);

  return item === undefined ? undefined : open.length > 0;
}

export function tagRows(db: Database, id: number) {
  return db
    .select({ name: tags.name })
    .from(itemTags)
    .innerJoin(tags, eq(tags.id, itemTags.tagId))
    .where(eq(itemTags.itemId, id))
    .orderBy(asc(ITEM_TAG_ORDER));
}

export function titledItems(db: Database, itemIds: ReadonlyArray<number>) {
  return db
    .select({ id: items.id, title: itemTitle() })
    .from(items)
    .leftJoin(digests, digestOn("stored"))
    .where(among(items.id, itemIds))
    .orderBy(asc(items.id));
}
