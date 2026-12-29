import { eq, sql } from "drizzle-orm";
import type { SQL, SQLWrapper } from "drizzle-orm";

import type { Database } from "../../../core/kernel/database.ts";
import { items, media } from "../../../core/schema/schema.ts";

export function itemPlaced(db: Database, itemId: number, topicId: SQL) {
  return db.update(items).set({ topicId }).where(eq(items.id, itemId));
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
        db.update(items).set({ postTextKey: null }).where(named(items.id, items.postTextKey)),
        db
          .update(media)
          .set({ outcome: "failed", fileKey: null, contentType: null, size: null })
          .where(named(media.itemId, media.fileKey)),
      ];
}

export function deletedItem(db: Database, itemId: number) {
  return db.delete(items).where(eq(items.id, itemId)).returning({ id: items.id });
}
