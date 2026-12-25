import { and, eq } from "drizzle-orm";
import type { SQL, SQLWrapper } from "drizzle-orm";

import type { Database } from "../../../core/kernel/database.ts";
import { among } from "../../../core/kernel/sql-expressions.ts";
import { media } from "../../../core/schema/schema.ts";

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

export function authorPicturesMissing(db: Database, missing: SQL) {
  return db
    .update(media)
    .set({
      outcome: "failed",
      reason: "file-missing",
      fileKey: null,
      contentType: null,
      size: null,
    })
    .where(and(eq(media.role, "author-picture"), missing));
}
