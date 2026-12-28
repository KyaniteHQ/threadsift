import { eq, sql } from "drizzle-orm";
import type { SQLWrapper } from "drizzle-orm";

import { coverTextOf } from "../../../core/contract/cover-text.ts";
import { itemImageOf } from "../../../core/contract/item-image.ts";
import type { ShelfItem } from "../../../core/contract/shelf-contract.ts";
import { DIGEST_VIEW_COLUMNS, digestOn } from "../../../core/digest-state/digest-stored.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { itemTitle } from "../../../core/kernel/item-title.ts";
import { inArray } from "../../../core/kernel/sql-expressions.ts";
import { digests, githubRepos, items } from "../../../core/schema/schema.ts";
import { READING_COLUMNS } from "./item-selection.ts";
import { COVER_COLUMNS } from "./item-view-columns.ts";
import { IMAGE_VIEW_COLUMNS } from "./media-reads.ts";

const SHELF_COLUMNS = {
  id: items.id,
  source: items.source,
  normalizedUrl: items.normalizedUrl,
  savedAt: items.savedAt,
  title: itemTitle(),
  summary: sql<string | null>`${digests.summary}`,
  digestTopic: DIGEST_VIEW_COLUMNS.digestTopic,
  digestTopicKey: DIGEST_VIEW_COLUMNS.digestTopicKey,
  digestTopicColor: DIGEST_VIEW_COLUMNS.digestTopicColor,
  ...COVER_COLUMNS,
  ...IMAGE_VIEW_COLUMNS,
  ...READING_COLUMNS,
};

export function shelfItems(db: Database) {
  return db
    .select(SHELF_COLUMNS)
    .from(items)
    .leftJoin(digests, digestOn("current"))
    .leftJoin(githubRepos, eq(githubRepos.itemId, items.id));
}

export type ShelfRow = Awaited<ReturnType<typeof shelfItems>>[number];

export function shelfItemOf({
  description,
  excerpt,
  firstKept,
  imageKey,
  imageAlt,
  ...item
}: Readonly<ShelfRow>): ShelfItem {
  return {
    ...item,
    image: itemImageOf({ imageKey, imageAlt }),
    cover: coverTextOf({ shownTitle: item.title, excerpt, description, firstKept }),
  };
}

export function shelfItemsRead(db: Database, ids: Readonly<SQLWrapper>) {
  return {
    rows: shelfItems(db).where(inArray(items.id, ids)),
    itemsOf: (rows: ReadonlyArray<Readonly<ShelfRow>>) => rows.map((row) => shelfItemOf(row)),
  };
}
