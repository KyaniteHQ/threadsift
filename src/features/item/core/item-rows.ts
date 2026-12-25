import { and, eq, sql } from "drizzle-orm";
import type { SQL, SQLWrapper } from "drizzle-orm";

import type { Database } from "../../../core/kernel/database.ts";
import { among } from "../../../core/kernel/sql-expressions.ts";
import { items, media } from "../../../core/schema/schema.ts";

export function itemPlaced(db: Database, itemId: number, topicId: SQL) {
  return db.update(items).set({ topicId }).where(eq(items.id, itemId));
}

export function topicItemsMoved(
  db: Database,
  {
    loser,
    survivor,
    itemIds,
  }: Readonly<{ loser: number; survivor: number; itemIds: ReadonlyArray<number> }>,
) {
  return db
    .update(items)
    .set({ topicId: survivor })
    .where(and(eq(items.topicId, loser), among(items.id, itemIds)));
}

export interface NamedFile {
  readonly owner: number;
  readonly key: string;
}

export function namedFilesMissing(db: Database, missing: ReadonlyArray<Readonly<NamedFile>>) {
  const pairs = JSON.stringify(missing.map(({ owner, key }) => [owner, key]));
  const named = (itemId: Readonly<SQLWrapper>, key: Readonly<SQLWrapper>) =>
    sql`(${itemId}, ${key}) in (select json_extract(value, '$[0]'), json_extract(value, '$[1]') from json_each(${pairs}))`;

  return missing.length === 0
    ? []
    : [
        db
          .update(items)
          .set({ postTextKey: null, articleWords: null })
          .where(named(items.id, items.postTextKey)),
        db
          .update(media)
          .set({
            outcome: "failed",
            reason: "file-missing",
            fileKey: null,
            contentType: null,
            size: null,
          })
          .where(and(eq(media.role, "author-picture"), named(media.itemId, media.fileKey))),
      ];
}

export function deletedItem(db: Database, itemId: number) {
  return db.delete(items).where(eq(items.id, itemId)).returning({ id: items.id });
}
