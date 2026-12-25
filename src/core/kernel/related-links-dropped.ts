import { and, eq, sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";

import type { Database } from "./database.ts";
import { closeMatchingJobs } from "./job-close.ts";
import { items, jobs, relatedItems } from "./schema.ts";
import { STALE } from "./vault-stale.ts";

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
