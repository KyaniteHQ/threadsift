import { eq } from "drizzle-orm";
import type { SQL } from "drizzle-orm";

import type { Database } from "../../../core/kernel/database.ts";
import { items } from "../../../core/schema/schema.ts";

export function postTextFilesMissing(db: Database, missing: SQL) {
  return db.update(items).set({ postTextKey: null, articleWords: null }).where(missing);
}

export function movedToTopic(db: Database, where: SQL, topicId: number | SQL) {
  return db.update(items).set({ topicId }).where(where);
}

export function deletedItem(db: Database, itemId: number) {
  return db.delete(items).where(eq(items.id, itemId)).returning({ id: items.id });
}
