import { and, eq, ne } from "drizzle-orm";

import type { Database } from "../../../core/kernel/database.ts";
import { items, searchParts, threadComments } from "../../../core/kernel/schema.ts";
import { PART_GROUPS } from "./search-part-groups.ts";
import { partOf, replacing } from "./search.ts";

export function keptCommentPartWrites(db: Database, itemId: number) {
  return [
    replacing(db, eq(items.id, itemId), PART_GROUPS.comments),
    db.insert(searchParts).select(
      db
        .select(partOf("comment", threadComments.body))
        .from(items)
        .innerJoin(threadComments, eq(threadComments.itemId, items.id))
        .where(
          and(eq(items.id, itemId), eq(threadComments.kept, true), ne(threadComments.body, "")),
        )
        .orderBy(threadComments.position),
    ),
  ] as const;
}
