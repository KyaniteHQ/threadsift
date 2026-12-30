import { eq, or, sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";

import { closeMatchingJobs } from "../../../core/jobs/job-close.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { beforeWrites } from "../../../core/library-hold/change.ts";
import { relatedItems } from "../../../core/schema/schema.ts";

export function linkedWith(itemId: number) {
  return or(eq(relatedItems.itemId, itemId), eq(relatedItems.relatedId, itemId));
}

export function relatedRowsDropped(db: Database, dropped: SQL | undefined) {
  return db.delete(relatedItems).where(sql`${dropped}`);
}

export function relatedWithdrawn(db: Database, itemId: number) {
  return beforeWrites([
    relatedRowsDropped(db, linkedWith(itemId)),
    ...closeMatchingJobs(db, { kind: "related_pick", itemId }),
  ]);
}
