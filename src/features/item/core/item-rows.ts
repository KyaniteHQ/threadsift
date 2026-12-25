import type { SQL } from "drizzle-orm";

import type { Database } from "../../../core/kernel/database.ts";
import { items } from "../../../core/schema/schema.ts";

export function postTextFilesMissing(db: Database, missing: SQL) {
  return db.update(items).set({ postTextKey: null, articleWords: null }).where(missing);
}
