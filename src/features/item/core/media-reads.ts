import { and, asc, eq, isNotNull, not, sql } from "drizzle-orm";

import { fileRouteOf } from "../../../core/contract/file-keys.ts";
import { readerUrl } from "../../../core/contract/reader-url.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { among } from "../../../core/kernel/sql-expressions.ts";
import { items, media } from "../../../core/schema/schema.ts";
import { resolvedFile } from "../../../core/stored-files/item-file-objects.ts";
import { MADE } from "./media-removal.ts";

const FIRST_STORED = sql`from ${media} where ${media.itemId} = ${items.id} and ${media.role} = 'photo' and ${media.outcome} = 'stored' order by ${media.position} limit 1`;

export const IMAGE_VIEW_COLUMNS = {
  imageKey: sql<string | null>`(select ${media.fileKey} ${FIRST_STORED})`.as("image_key"),
  imageAlt: sql<string | null>`(select ${media.alt} ${FIRST_STORED})`.as("image_alt"),
};

export function picturesMissing() {
  return sql<number>`(select count(*) from ${media} where ${media.itemId} = ${items.id} and ${media.role} = 'photo' and ${media.outcome} = 'failed' and ${not(MADE)})`.as(
    "pictures_missing",
  );
}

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

type SizedRow = Readonly<Awaited<ReturnType<typeof sizedImageRows>>[number]>;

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
