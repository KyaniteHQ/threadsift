import { and, eq, not, sql } from "drizzle-orm";
import type { SQLWrapper } from "drizzle-orm";

import type { Database } from "../../../core/kernel/database.ts";
import { among } from "../../../core/kernel/sql-expressions.ts";
import { media } from "../../../core/schema/schema.ts";

export const MADE_PICTURE = { sourceUrl: "made:codex", position: 1000 } as const;

export const MADE = eq(media.sourceUrl, MADE_PICTURE.sourceUrl);

export const MADE_PICTURE_STORED = sql`(${MADE} and ${eq(media.outcome, "stored")})`;

export function madePictureDropped(db: Database, itemId: number) {
  return db.delete(media).where(and(eq(media.itemId, itemId), MADE));
}

export function fetchedMediaDropped(db: Database, itemId: number | Readonly<SQLWrapper>) {
  return db.delete(media).where(and(eq(media.itemId, itemId), not(MADE_PICTURE_STORED)));
}

export function itemMediaDropped(db: Database, itemId: number | Readonly<SQLWrapper>) {
  return db.delete(media).where(eq(media.itemId, itemId));
}

export function mediaDropped(db: Database, itemId: number, ids: ReadonlyArray<number>) {
  return db.delete(media).where(and(eq(media.itemId, itemId), among(media.id, ids)));
}

export function authorPicturesDropped(db: Database, itemId: number, ids: ReadonlyArray<number>) {
  return db
    .delete(media)
    .where(and(eq(media.itemId, itemId), eq(media.role, "author-picture"), among(media.id, ids)));
}
