import { and, eq, sql } from "drizzle-orm";
import type { SQLWrapper } from "drizzle-orm";

import type { Database } from "../kernel/database.ts";
import { evenIfOvertaken } from "../kernel/guards.ts";
import { itemTags, tags } from "../schema/schema.ts";

export function itemTagsRemoved(
  db: Database,
  itemId: number | Readonly<SQLWrapper>,
  condition?: Readonly<SQLWrapper>,
) {
  return db
    .delete(itemTags)
    .where(
      and(
        eq(itemTags.itemId, itemId),
        condition === undefined ? evenIfOvertaken(sql`1`) : sql`${condition}`,
      ),
    );
}

export function itemsTagged(db: Database, filed: string) {
  return [
    db
      .delete(itemTags)
      .where(
        sql`${itemTags.itemId} in (select json_extract(value, '$.id') from json_each(${filed}))`,
      ),
    db.insert(itemTags).select(
      db
        .select({
          itemId: sql<number>`json_extract(filed.value, '$.id')`.as("item_id"),
          tagId: tags.id,
        })
        .from(sql`json_each(${filed}) as filed, json_each(filed.value, '$.tags') as named`)
        .innerJoin(tags, sql`${tags.key} = named.value`)
        .orderBy(sql`filed.key`, sql`named.key`),
    ),
  ] as const;
}
