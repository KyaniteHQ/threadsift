import { and, eq, sql } from "drizzle-orm";
import type { SQLWrapper } from "drizzle-orm";

import type { Database } from "../kernel/database.ts";
import { evenIfOvertaken } from "../kernel/guards.ts";
import { amongJson } from "../kernel/sql-expressions.ts";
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

export function itemTagsSet(db: Database, itemId: number, tagKeys: string) {
  return [
    itemTagsRemoved(
      db,
      itemId,
      sql`${itemTags.tagId} not in (select id from ${tags} where ${amongJson(tags.key, tagKeys)})`,
    ),
    db
      .insert(itemTags)
      .select(
        db
          .select({ itemId: sql<number>`${itemId}`.as("item_id"), tagId: tags.id })
          .from(sql`json_each(${tagKeys}) wanted`)
          .innerJoin(tags, sql`${tags.key} = wanted.value`)
          .where(sql`1`),
      )
      .onConflictDoNothing(),
  ] as const;
}
