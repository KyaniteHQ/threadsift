import { and, eq, or, sql } from "drizzle-orm";

import {
  deletedUndigestedTasks,
  sentRepliesCleared,
  sentTextCleared,
} from "../../../core/kernel/ai-task-rows.ts";
import { beforeWrites, written } from "../../../core/kernel/change.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { markerCleared } from "../../../core/kernel/digest-marker.ts";
import { digestDropped } from "../../../core/kernel/digest-stored.ts";
import { retiredExports } from "../../../core/kernel/export-retire.ts";
import { closeMatchingJobs } from "../../../core/kernel/job-close.ts";
import { itemLogDropped } from "../../../core/kernel/log-writes.ts";
import { relatedRowsDropped } from "../../../core/kernel/related-links-dropped.ts";
import { aiTasks, items, jobs, relatedItems } from "../../../core/kernel/schema.ts";
import { suppliedDropped } from "../../../core/kernel/supplied-digest.ts";
import { STALE } from "../../../core/kernel/vault-stale.ts";
import { itemTagsUnlinked } from "../../wiki/core/catalog.ts";
import { retiredAbout } from "../../wiki/core/proposal-retire.ts";
import { departingOverview } from "../../wiki/core/topic-departure.ts";

export function dependentsWithdrawn(db: Database, itemId: number, now: number) {
  const linked = or(eq(relatedItems.itemId, itemId), eq(relatedItems.relatedId, itemId));
  const picking = and(eq(jobs.itemId, itemId), eq(jobs.kind, "related_pick")) ?? sql`0`;

  return {
    topic: departingOverview(db, itemId, sql`null`),
    vault: beforeWrites(STALE.itemDependents(db, itemId)),
    proposals: beforeWrites(retiredAbout(db, itemId)),
    exports: beforeWrites(retiredExports(db, now)),
    log: written([itemLogDropped(db, itemId)]),
    related: written([relatedRowsDropped(db, linked), ...closeMatchingJobs(db, picking)]),
  };
}

export function digestWithdrawn(db: Database, itemId: number) {
  return written([
    itemTagsUnlinked(db, itemId),
    digestDropped(db, itemId),
    suppliedDropped(db, eq(items.id, itemId)),
    markerCleared(db, itemId),
    deletedUndigestedTasks(db, eq(aiTasks.itemId, itemId)),
    ...sentTextCleared(db, itemId),
  ]);
}

export function replyCopiesWithdrawn(
  db: Database,
  itemId: number,
  gone: ReadonlyArray<string>,
  now: number,
) {
  return {
    exports: beforeWrites(retiredExports(db, now)),
    sent: beforeWrites([sentRepliesCleared(db, itemId, gone)]),
  };
}
