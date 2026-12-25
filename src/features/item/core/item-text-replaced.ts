import type { SQL } from "drizzle-orm";

import type { Database } from "../../../core/kernel/database.ts";
import { IS_READ, items } from "../../../core/schema/schema.ts";
import { STALE } from "../../../core/vault-queue/vault-stale.ts";

const READING_AFTER = {
  "other-text": { readingProgress: null, readToEnd: false },
  "post-gone": { readingProgress: null, readToEnd: IS_READ },
};

export function itemTextReplaced(db: Database, where: SQL, by: keyof typeof READING_AFTER) {
  return [
    db.update(items).set(READING_AFTER[by]).where(where),
    ...STALE.itemChanged(db, where),
  ] as const;
}
