import { and, eq, or, sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";

import { closeMatchingJobs } from "../../../core/jobs/job-close.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { beforeWrites } from "../../../core/library-hold/change.ts";
import { itemRevisions, relatedItems } from "../../../core/schema/schema.ts";

export function linkedWith(itemId: number) {
  return or(eq(relatedItems.itemId, itemId), eq(relatedItems.relatedId, itemId));
}

export function relatedRowsDropped(db: Database, dropped: SQL | undefined) {
  return db.delete(relatedItems).where(sql`${dropped}`);
}

export function reasonsOutdated(db: Database, outdated: SQL | undefined) {
  return db
    .update(relatedItems)
    .set({ reasonOutdated: true })
    .where(and(eq(relatedItems.reasonOutdated, false), sql`${outdated}`));
}

export function linksToDropped(db: Database, itemId: number) {
  const listing = eq(relatedItems.relatedId, itemId);
  const before = db
    .select({ id: itemRevisions.itemId, revision: itemRevisions.revision })
    .from(relatedItems)
    .innerJoin(itemRevisions, eq(itemRevisions.itemId, relatedItems.itemId))
    .where(listing);

  return { before, dropped: relatedRowsDropped(db, listing) };
}

export function relatedWithdrawn(db: Database, itemId: number) {
  return beforeWrites([
    relatedRowsDropped(db, linkedWith(itemId)),
    ...closeMatchingJobs(db, { kind: "related_pick", itemId }),
  ]);
}
