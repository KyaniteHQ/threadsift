import { and, eq, or, sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";

import { closeMatchingJobs } from "../../../core/jobs/job-close.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { written } from "../../../core/library-hold/change.ts";
import { items, jobs, relatedItems } from "../../../core/schema/schema.ts";
import { STALE } from "../../../core/vault-queue/vault-stale.ts";

export function relatedRowsDropped(db: Database, dropped: SQL | undefined) {
  return db.delete(relatedItems).where(sql`${dropped}`);
}

export function relatedLinksDropped(db: Database, dropped: SQL) {
  const sources = sql`select ${relatedItems.itemId} from ${relatedItems} where ${dropped}`;

  return [
    ...closeMatchingJobs(
      db,
      and(eq(jobs.kind, "related_pick"), sql`${jobs.itemId} in (${sources})`) ?? sql`0`,
    ),
    ...STALE.itemChanged(db, sql`${items.id} in (${sources})`),
    relatedRowsDropped(db, dropped),
  ] as const;
}

export function relatedWithdrawn(db: Database, itemId: number) {
  const linked = or(eq(relatedItems.itemId, itemId), eq(relatedItems.relatedId, itemId));
  const picking = and(eq(jobs.itemId, itemId), eq(jobs.kind, "related_pick")) ?? sql`0`;

  return written([relatedRowsDropped(db, linked), ...closeMatchingJobs(db, picking)]);
}
