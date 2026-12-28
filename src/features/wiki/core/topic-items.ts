import { and, desc, eq, sql } from "drizzle-orm";

import { formatCursor } from "../../../core/contract/item-cursor.ts";
import type { SavedPosition } from "../../../core/contract/item-cursor.ts";
import { itemImageOf } from "../../../core/contract/item-image.ts";
import { PAGE_SIZE, pageTail } from "../../../core/contract/paging.ts";
import { digestOn } from "../../../core/digest-state/digest-stored.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { columnAs } from "../../../core/kernel/sql-expressions.ts";
import { digests, items } from "../../../core/schema/schema.ts";
import { IMAGE_VIEW_COLUMNS } from "../../item/core/media-reads.ts";
import type { TopicRef } from "./topic-coverage.ts";

export function topicItemRows(
  db: Database,
  topicId: TopicRef,
  cursor: Readonly<SavedPosition> | null,
) {
  const after =
    cursor === null
      ? undefined
      : sql`(${items.savedAt}, ${items.id}) < (${cursor.savedAt}, ${cursor.id})`;

  const page = db
    .select({ id: items.id })
    .from(items)
    .innerJoin(digests, digestOn("current"))
    .where(and(sql`${items.topicId} = ${topicId}`, after))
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
      digest: columnAs(digests.id, "digest"),
      ...IMAGE_VIEW_COLUMNS,
    })
    .from(page)
    .innerJoin(items, eq(items.id, page.id))
    .innerJoin(digests, digestOn("current"))
    .orderBy(desc(items.savedAt), desc(items.id));
}

export function topicItems(rows: Awaited<ReturnType<typeof topicItemRows>>) {
  const page = pageTail(rows, PAGE_SIZE, ({ savedAt, id }) =>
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
