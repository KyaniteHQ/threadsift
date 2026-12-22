import { and, eq, inArray, or, sql } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";

import {
  deletedUndigestedTasks,
  sentRepliesCleared,
  sentTextCleared,
} from "../../../core/kernel/ai-task-rows.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { markerCleared } from "../../../core/kernel/digest-marker.ts";
import { retiredExports } from "../../../core/kernel/export-retire.ts";
import { closeMatchingJobs } from "../../../core/kernel/job-close.ts";
import {
  aiTasks,
  digests,
  itemTags,
  items,
  jobs,
  logEntries,
  relatedItems,
  searchParts,
} from "../../../core/kernel/schema.ts";
import type { SearchPartKind } from "../../../core/kernel/search-tables.ts";
import { suppliedDropped } from "../../../core/kernel/supplied-digest.ts";
import { STALE } from "../../../core/kernel/vault-stale.ts";
import { commentPartWrites } from "../../item/core/search.ts";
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
    suppliedDropped(db, eq(items.id, itemId)),
    markerCleared(db, itemId),
    deletedUndigestedTasks(db, eq(aiTasks.itemId, itemId)),
    ...sentTextCleared(db, itemId),
    ...closeMatchingJobs(db, and(eq(jobs.itemId, itemId), eq(jobs.kind, "related_pick")) ?? sql`0`),
    ...retiredAbout(db, itemId),
    ...retiredExports(db, now),
  ];
}

export function replyCopyWrites(
  db: Database,
  itemId: number,
  replies: { readonly gone: ReadonlyArray<string>; readonly keptBodies: ReadonlyArray<string> },
  now: number,
): ReadonlyArray<BatchItem<"sqlite">> {
  return [
    ...commentPartWrites(db, eq(items.id, itemId), replies.keptBodies),
    sentRepliesCleared(db, itemId, replies.gone),
    ...retiredExports(db, now),
  ];
}
