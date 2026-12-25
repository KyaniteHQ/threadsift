import { and, eq, or, sql } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";

import {
  deletedUndigestedTasks,
  sentRepliesCleared,
  sentTextCleared,
} from "../../../core/kernel/ai-task-rows.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { markerCleared } from "../../../core/kernel/digest-marker.ts";
import { digestDropped } from "../../../core/kernel/digest-stored.ts";
import { retiredExports } from "../../../core/kernel/export-retire.ts";
import { closeMatchingJobs } from "../../../core/kernel/job-close.ts";
import { itemLogDropped } from "../../../core/kernel/log-writes.ts";
import { relatedRowsDropped } from "../../../core/kernel/related-links-dropped.ts";
import { aiTasks, items, jobs, relatedItems } from "../../../core/kernel/schema.ts";
import type { SearchPartKind } from "../../../core/kernel/search-tables.ts";
import { suppliedDropped } from "../../../core/kernel/supplied-digest.ts";
import { STALE } from "../../../core/kernel/vault-stale.ts";
import { commentPartWrites, itemPartsDropped } from "../../item/core/search.ts";
import { itemTagsUnlinked } from "../../wiki/core/catalog.ts";
import { retiredAbout } from "../../wiki/core/proposal-retire.ts";

const DERIVED_PARTS: ReadonlyArray<SearchPartKind> = ["digest-title", "summary", "tags"];

export function derivedWrites(
  db: Database,
  itemId: number,
  now: number,
): ReadonlyArray<BatchItem<"sqlite">> {
  return [
    ...STALE.itemDependents(db, itemId),
    itemLogDropped(db, itemId),
    itemPartsDropped(db, itemId, DERIVED_PARTS),
    relatedRowsDropped(db, or(eq(relatedItems.itemId, itemId), eq(relatedItems.relatedId, itemId))),
    itemTagsUnlinked(db, itemId),
    digestDropped(db, itemId),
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
