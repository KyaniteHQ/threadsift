import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

import { items } from "./item-tables.ts";

export const pendingPages = sqliteTable("pending_pages", {
  itemId: integer("item_id")
    .primaryKey()
    .references(() => items.id, { onDelete: "cascade" }),
  address: text("address").notNull(),
  page: text("page").notNull(),
});
