import type { SQL } from "drizzle-orm";

import type { Database } from "../../../core/kernel/database.ts";
import { items } from "../../../core/schema/schema.ts";

const READING_AFTER = {
  "other-text": { readingProgress: null, readToEnd: false },
  "post-gone": { readingProgress: null },
};

export function itemTextReplaced(db: Database, where: SQL, by: keyof typeof READING_AFTER) {
  return db.update(items).set(READING_AFTER[by]).where(where);
}
