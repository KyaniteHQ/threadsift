import { and, eq, inArray, or } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";

import { deletedUndigestedTasks } from "../../../core/kernel/ai-task-rows.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { retiredExports } from "../../../core/kernel/export-retire.ts";
import {
  aiTasks,
  digests,
  itemTags,
  logEntries,
  relatedItems,
  searchParts,
} from "../../../core/kernel/schema.ts";
import type { SearchPartKind } from "../../../core/kernel/search-tables.ts";
import { STALE } from "../../../core/kernel/vault-stale.ts";
import { retiredAbout } from "../../wiki/core/proposal-retire.ts";

const DERIVED_PARTS: ReadonlyArray<SearchPartKind> = ["digest-title", "summary", "tags"];

export function derivedWrites(
  db: Database,
  itemId: number,
  now: number,
): ReadonlyArray<BatchItem<"sqlite">> {
  return [
    ...STALE.itemDependents(db, itemId),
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
