import { and, eq, notExists, sql } from "drizzle-orm";
import type { SQL, SQLWrapper } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";

import type { Database } from "../kernel/database.ts";
import { evenIfOvertaken } from "../kernel/guards.ts";
import { amongJson } from "../kernel/sql-expressions.ts";
import { itemTags, tags } from "../schema/schema.ts";

const siblingTags = alias(itemTags, "sibling");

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

export function itemTagsMerged(
  db: Database,
  { loser, survivor }: Readonly<{ loser: number; survivor: number }>,
  within: (itemId: Readonly<SQLWrapper>) => SQL,
) {
  const holdsSurvivor = db
    .select({ one: sql`1` })
    .from(siblingTags)
    .where(and(eq(siblingTags.itemId, itemTags.itemId), eq(siblingTags.tagId, survivor)));

  return [
    db
      .update(itemTags)
      .set({ tagId: survivor })
      .where(and(eq(itemTags.tagId, loser), within(itemTags.itemId), notExists(holdsSurvivor))),
    db.delete(itemTags).where(and(eq(itemTags.tagId, loser), within(itemTags.itemId))),
  ] as const;
}
