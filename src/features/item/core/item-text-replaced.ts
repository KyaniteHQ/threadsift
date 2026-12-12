import type { SQL } from "drizzle-orm";

import type { Database } from "../../../core/kernel/database.ts";
import { items } from "../../../core/kernel/schema.ts";
import { STALE } from "../../../core/kernel/vault-stale.ts";

export function itemTextReplaced(db: Database, where: SQL) {
  return [
    db.update(items).set({ readingProgress: null, readToEnd: false }).where(where),
    ...STALE.itemChanged(db, where),
  ] as const;
}
