import { and, not, sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";

import type { Database } from "../../../core/kernel/database.ts";
import { items } from "../../../core/kernel/schema.ts";
import { STALE } from "../../../core/kernel/vault-stale.ts";

export function itemTextReplaced(db: Database, where: SQL, sameTextAt: number | null) {
  const unchanged = sameTextAt === null ? sql`0` : sql`${items.generation} = ${sameTextAt + 1}`;

  return [
    db
      .update(items)
      .set({ readingProgress: null, readToEnd: false })
      .where(and(where, not(unchanged))),
    ...STALE.itemChanged(db, where),
  ] as const;
}
