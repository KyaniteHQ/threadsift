import { and, eq, isNotNull, sql } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";

import type { Database } from "../../../core/kernel/database.ts";
import type { MediaKind, MediaOutcome, MediaRole } from "../../../core/schema/media-tables.ts";
import { media } from "../../../core/schema/schema.ts";
import type { MediaRowValue, SavedImages } from "./article-images.ts";

const FIELD = (name: string) => sql.raw(`json_extract(value, '$.${name}')`);

export function mediaKeysOf(db: Database, itemId: number) {
  return db
    .select({ key: media.fileKey })
    .from(media)
    .where(and(eq(media.itemId, itemId), isNotNull(media.fileKey)));
}

export async function savedImagesOf(db: Database, itemId: number): Promise<SavedImages> {
  const rows = await db
    .select()
    .from(media)
    .where(and(eq(media.itemId, itemId), eq(media.kind, "image"), eq(media.outcome, "stored")));

  return new Map(rows.map(({ id: _id, itemId: _itemId, ...row }) => [row.sourceUrl, row]));
}

function incomingColumns(itemId: number) {
  return {
    id: sql<null>`null`.as("id"),
    itemId: sql<number>`${itemId}`.as("item_id"),
    kind: sql<MediaKind>`${FIELD("kind")}`.as("kind"),
    role: sql<MediaRole>`${FIELD("role")}`.as("role"),
    sourceUrl: sql<string>`${FIELD("sourceUrl")}`.as("source_url"),
    finalUrl: sql<string | null>`${FIELD("finalUrl")}`.as("final_url"),
    position: sql<number>`${FIELD("position")}`.as("position"),
    alt: sql<string>`${FIELD("alt")}`.as("alt"),
    width: sql<number | null>`${FIELD("width")}`.as("width"),
    height: sql<number | null>`${FIELD("height")}`.as("height"),
    outcome: sql<MediaOutcome>`${FIELD("outcome")}`.as("outcome"),
    reason: sql<string | null>`${FIELD("reason")}`.as("reason"),
    fileKey: sql<string | null>`${FIELD("fileKey")}`.as("file_key"),
    contentType: sql<string | null>`${FIELD("contentType")}`.as("content_type"),
    size: sql<number | null>`${FIELD("size")}`.as("size"),
  };
}

export function mediaWrites(
  db: Database,
  itemId: number,
  rows: ReadonlyArray<MediaRowValue>,
): ReadonlyArray<BatchItem<"sqlite">> {
  const json = JSON.stringify(rows);

  const kept = sql`exists (select 1 from json_each(${json}) where ${FIELD("kind")} = ${media.kind} and ${FIELD("sourceUrl")} = ${media.sourceUrl})`;

  return [
    db.delete(media).where(and(eq(media.itemId, itemId), sql`not ${kept}`)),
    db
      .insert(media)
      .select(
        db
          .select(incomingColumns(itemId))
          .from(sql`json_each(${json})`)
          .where(sql`1`),
      )
      .onConflictDoUpdate({
        target: [media.itemId, media.kind, media.sourceUrl],
        set: {
          role: sql`excluded.role`,
          alt: sql`excluded.alt`,
          width: sql`excluded.width`,
          height: sql`excluded.height`,
          finalUrl: sql`excluded.final_url`,
          position: sql`excluded.position`,
          outcome: sql`excluded.outcome`,
          reason: sql`excluded.reason`,
          fileKey: sql`excluded.file_key`,
          contentType: sql`excluded.content_type`,
          size: sql`excluded.size`,
        },
      }),
  ];
}
