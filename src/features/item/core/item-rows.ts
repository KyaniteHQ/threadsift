import { eq, sql } from "drizzle-orm";
import type { SQLWrapper } from "drizzle-orm";

import type { Database } from "../../../core/kernel/database.ts";
import { itemRevisions, items, media, topics } from "../../../core/schema/schema.ts";

export function itemsPlaced(db: Database, filed: string) {
  const topicId = sql`(select ${topics.id} from ${topics} where ${topics.key} = json_extract(filed.value, '$.topic'))`;

  return db
    .update(items)
    .set({ topicId })
    .from(sql`json_each(${filed}) as filed`)
    .where(
      sql`${items.id} = json_extract(filed.value, '$.id') and ${items.topicId} is not ${topicId}`,
    );
}

export function itemsTouched(db: Database, which: Readonly<SQLWrapper>) {
  return db
    .update(items)
    .set({ topicId: sql`${items.topicId}` })
    .where(sql`${which}`);
}

export function itemsUnchanged(reads: ReadonlyArray<Readonly<{ id: number; revision: number }>>) {
  const read = JSON.stringify(reads.map(({ id, revision }) => [id, revision]));

  return sql`not exists (select 1 from json_each(${read}) as read where not exists (select 1 from ${itemRevisions} where ${itemRevisions.itemId} = json_extract(read.value, '$[0]') and ${itemRevisions.revision} = json_extract(read.value, '$[1]')))`;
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
