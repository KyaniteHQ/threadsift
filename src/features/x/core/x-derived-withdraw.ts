import { and, eq, inArray, or, sql } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";

import { deletedUndigestedTasks } from "../../../core/kernel/ai-task-rows.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { retiredExports } from "../../../core/kernel/export-retire.ts";
import {
  aiTasks,
  digests,
  itemTags,
  items,
  logEntries,
  relatedItems,
  searchParts,
  topicPages,
} from "../../../core/kernel/schema.ts";
import type { SearchPartKind } from "../../../core/kernel/search-tables.ts";
import { STALE } from "../../../core/kernel/vault-stale.ts";
import { retiredAbout } from "../../wiki/core/proposal-retire.ts";
import { departingOverview } from "../../wiki/core/topic-departure.ts";

const DERIVED_PARTS: readonly SearchPartKind[] = ["digest-title", "summary", "tags"];

export async function topicOfItem(db: Database, itemId: number) {
  const [row] = await db
    .select({
      topicId: items.topicId,
      address: items.originalUrl,
      normalizedUrl: items.normalizedUrl,
    })
    .from(items)
    .where(eq(items.id, itemId));

  return row;
}

export function derivedWrites(
  db: Database,
  itemId: number,
  topicId: number | null,
  now: number,
): readonly BatchItem<"sqlite">[] {
  return [
    ...departingOverview(db, itemId, sql`null`),
    ...(topicId === null
      ? []
      : [db.update(topicPages).set({ overview: null }).where(eq(topicPages.topicId, topicId))]),
    ...STALE.itemDeleted(db, itemId),
    db.delete(logEntries).where(eq(logEntries.itemId, itemId)),
    db
      .delete(searchParts)
      .where(and(eq(searchParts.itemId, itemId), inArray(searchParts.kind, [...DERIVED_PARTS]))),
    db
      .delete(relatedItems)
      .where(or(eq(relatedItems.itemId, itemId), eq(relatedItems.relatedId, itemId))),
    db.delete(itemTags).where(eq(itemTags.itemId, itemId)),
    db.delete(digests).where(eq(digests.itemId, itemId)),
    deletedUndigestedTasks(db, eq(aiTasks.itemId, itemId)),
    ...retiredAbout(db, itemId),
    ...retiredExports(db, now),
  ];
}
