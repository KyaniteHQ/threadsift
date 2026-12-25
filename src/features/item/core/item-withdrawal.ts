import { eq, sql } from "drizzle-orm";

import type { Database } from "../../../core/kernel/database.ts";
import { items } from "../../../core/kernel/schema.ts";
import type { ItemRow } from "../../../core/kernel/schema.ts";

export function clearedItem(db: Database, itemId: number, xNote: ItemRow["xNote"]) {
  return db
    .update(items)
    .set({
      postText: null,
      postTextKey: null,
      title: null,
      author: null,
      postedAt: null,
      topicId: null,
      generation: sql`${items.generation} + 1`,
      fetch: "status",
      xNote,
      reason: null,
    })
    .where(eq(items.id, itemId));
}

export function regeneratedItem(
  db: Database,
  itemId: number,
  generation: number,
  fetched: Readonly<Pick<ItemRow, "postText" | "title">> | null | undefined,
) {
  return db
    .update(items)
    .set({ topicId: null, generation, ...fetched })
    .where(eq(items.id, itemId));
}
