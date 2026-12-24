import { and, asc, eq, isNotNull, sql } from "drizzle-orm";

import { fileRouteOf } from "../../../core/contract/file-keys.ts";
import { readerUrl } from "../../../core/contract/reader-url.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { resolvedFile } from "../../../core/kernel/item-file-objects.ts";
import { items, media } from "../../../core/kernel/schema.ts";
import { among } from "../../../core/kernel/sql-expressions.ts";

const FIRST_STORED = sql`from ${media} where ${media.itemId} = ${items.id} and ${media.role} = 'photo' and ${media.outcome} = 'stored' order by ${media.position} limit 1`;

export const HAS_IMAGE = sql`exists (select 1 ${FIRST_STORED})`;

export const IMAGE_VIEW_COLUMNS = {
  imageKey: sql<string | null>`(select ${media.fileKey} ${FIRST_STORED})`.as("image_key"),
  imageAlt: sql<string | null>`(select ${media.alt} ${FIRST_STORED})`.as("image_alt"),
};

export function sizedImageRows(db: Database, itemId: number) {
  return db
    .select({
      key: media.fileKey,
      width: media.width,
      height: media.height,
      sourceUrl: media.sourceUrl,
    })
    .from(media)
    .where(
      and(
        eq(media.itemId, itemId),
        eq(media.outcome, "stored"),
        isNotNull(media.width),
        isNotNull(media.height),
      ),
    )
    .orderBy(asc(media.position));
}

type SizedRow = Readonly<{
  key: string | null;
  width: number | null;
  height: number | null;
  sourceUrl: string;
}>;

export function sizedImagesOf(rows: ReadonlyArray<SizedRow>) {
  return rows.flatMap(({ key, width, height, sourceUrl }) =>
    key === null || width === null || height === null
      ? []
      : [{ url: fileRouteOf(key), width, height, sourceUrl: readerUrl(sourceUrl) }],
  );
}

export function storedFilesOfItems(db: Database, itemIds: ReadonlyArray<number>) {
  return db
    .select({
      itemId: media.itemId,
      key: media.fileKey,
      location: resolvedFile(media.fileKey).as("location"),
      size: media.size,
    })
    .from(media)
    .where(and(among(media.itemId, itemIds), eq(media.outcome, "stored"), isNotNull(media.fileKey)))
    .orderBy(asc(media.itemId), asc(media.position));
}

export function storedFileRows(db: Database, itemId: number) {
  return db
    .select({
      key: media.fileKey,
      location: resolvedFile(media.fileKey).as("location"),
      size: media.size,
    })
    .from(media)
    .where(and(eq(media.itemId, itemId), eq(media.outcome, "stored"), isNotNull(media.fileKey)))
    .orderBy(asc(media.position));
}
