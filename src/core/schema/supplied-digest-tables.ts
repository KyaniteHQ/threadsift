import { sql } from "drizzle-orm";
import { check, integer, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

import { items } from "./item-tables.ts";
import { jsonArray } from "./schema-checks.ts";

export const suppliedDigests = sqliteTable(
  "supplied_digests",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    itemId: integer("item_id")
      .notNull()
      .references(() => items.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    topic: text("topic").notNull(),
    tags: text("tags", { mode: "json" }).$type<ReadonlyArray<string>>().notNull(),
    summary: text("summary").notNull(),
    keyPoints: text("key_points", { mode: "json" }).$type<ReadonlyArray<string>>().notNull(),
    keptComments: text("kept_comments", { mode: "json" }).$type<ReadonlyArray<string>>().notNull(),
  },
  (table) => [
    uniqueIndex("supplied_digests_item").on(table.itemId),
    check(
      "supplied_digests_lists_check",
      sql`${jsonArray(table.tags)} and ${jsonArray(table.keyPoints)} and ${jsonArray(table.keptComments)}`,
    ),
  ],
);
