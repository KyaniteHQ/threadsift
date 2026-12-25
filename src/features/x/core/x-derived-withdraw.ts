import { and, eq, or, sql } from "drizzle-orm";

import {
  deletedUndigestedTasks,
  sentRepliesCleared,
  sentTextCleared,
} from "../../../core/ai-tasks/ai-task-rows.ts";
import { markerCleared } from "../../../core/digest-state/digest-marker.ts";
import { digestDropped } from "../../../core/digest-state/digest-stored.ts";
import { suppliedDropped } from "../../../core/digest-state/supplied-digest.ts";
import { closeMatchingJobs } from "../../../core/jobs/job-close.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { beforeWrites, written } from "../../../core/library-hold/change.ts";
import { itemLogDropped } from "../../../core/log/log-writes.ts";
import { aiTasks, items, jobs, relatedItems } from "../../../core/schema/schema.ts";
import { STALE } from "../../../core/vault-queue/vault-stale.ts";
import { retiredExports } from "../../export/core/export-retire.ts";
import { relatedRowsDropped } from "../../related/core/related-links-dropped.ts";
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
