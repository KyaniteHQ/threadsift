import { eq, sql } from "drizzle-orm";

import { coverTextOf } from "../../../core/contract/cover-text.ts";
import { itemImageOf } from "../../../core/contract/item-image.ts";
import type { ShelfItem } from "../../../core/contract/shelf-contract.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { DIGEST_VIEW_COLUMNS, digestOn } from "../../../core/kernel/digest-stored.ts";
import { itemTitle } from "../../../core/kernel/item-title.ts";
import { digests, githubRepos, items } from "../../../core/kernel/schema.ts";
import { IMAGE_VIEW_COLUMNS } from "../../media/core/media-reads.ts";
import { READING_COLUMNS } from "./item-selection.ts";
import { COVER_COLUMNS } from "./item-view-columns.ts";

const SHELF_COLUMNS = {
  id: items.id,
  source: items.source,
  kind: items.kind,
  normalizedUrl: items.normalizedUrl,
  originalUrl: items.originalUrl,
  community: items.community,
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
  kind,
  originalUrl,
  community,
  description,
  excerpt,
  firstKept,
  imageKey,
  imageAlt,
  ...item
}: Readonly<ShelfRow>): ShelfItem {
  const { source, normalizedUrl, title: shownTitle } = item;
  const place = { source, kind, normalizedUrl, originalUrl, community };

  return {
    ...item,
    image: itemImageOf({ imageKey, imageAlt }),
    cover: coverTextOf({ ...place, shownTitle, excerpt, description, firstKept }),
  };
}
