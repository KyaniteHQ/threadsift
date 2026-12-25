import { and, desc, eq, sql } from "drizzle-orm";

import { formatCursor } from "../../../core/contract/item-cursor.ts";
import type { SavedPosition } from "../../../core/contract/item-cursor.ts";
import { itemImageOf } from "../../../core/contract/item-image.ts";
import { PAGE_SIZE, pageTail } from "../../../core/contract/paging.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { digests, items } from "../../../core/schema/schema.ts";
import { IMAGE_VIEW_COLUMNS } from "../../media/core/media-reads.ts";

function pageQuery(db: Database, topicId: number, cursor: Readonly<SavedPosition> | null) {
  const after =
    cursor === null
      ? undefined
      : sql`(${items.savedAt}, ${items.id}) < (${cursor.savedAt}, ${cursor.id})`;

  const page = db
    .select({ id: items.id })
    .from(items)
    .innerJoin(digests, eq(digests.itemId, items.id))
    .where(and(eq(items.topicId, topicId), after))
    .orderBy(desc(items.savedAt), desc(items.id))
    .limit(PAGE_SIZE + 1)
    .as("page");

  return db
    .select({
      id: items.id,
      source: items.source,
      savedAt: items.savedAt,
      title: digests.title,
      summary: digests.summary,
      digest: digests.id,
      ...IMAGE_VIEW_COLUMNS,
    })
    .from(page)
    .innerJoin(items, eq(items.id, page.id))
    .innerJoin(digests, eq(digests.itemId, items.id))
    .orderBy(desc(items.savedAt), desc(items.id));
}

export async function topicItems(
  db: Database,
  topicId: number,
  cursor: Readonly<SavedPosition> | null,
) {
  const page = pageTail(await pageQuery(db, topicId, cursor), PAGE_SIZE, ({ savedAt, id }) =>
    formatCursor({ sort: "saved-newest", savedAt, id }),
  );

  return {
    items: page.items.map(({ imageKey, imageAlt, ...item }) => ({
      ...item,
      image: itemImageOf({ imageKey, imageAlt }),
    })),
    next: page.next,
  };
}
