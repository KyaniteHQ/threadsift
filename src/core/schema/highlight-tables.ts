import { sql } from "drizzle-orm";
import { check, index, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

import { HIGHLIGHT_STATUSES } from "../contract/highlight-contract.ts";
import { items } from "./item-tables.ts";
import { listed } from "./schema-checks.ts";

export const highlights = sqliteTable(
  "highlights",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    itemId: integer("item_id")
      .notNull()
      .references(() => items.id, { onDelete: "cascade" }),
    commentId: text("comment_id"),
    exact: text("exact").notNull(),
    prefix: text("prefix").notNull(),
    suffix: text("suffix").notNull(),
    hint: integer("hint").notNull(),
    createdAt: integer("created_at").notNull(),
    status: text("status", { enum: HIGHLIGHT_STATUSES }).notNull(),
    start: integer("start"),
    note: text("note"),
    noteRevision: integer("note_revision").notNull().default(0),
  },
  (table) => [
    check("highlights_status_check", sql`${table.status} in (${listed(HIGHLIGHT_STATUSES)})`),
    index("highlights_item").on(table.itemId),
    index("highlights_created_at").on(table.createdAt),
    check(
      "highlights_start_when_attached",
      sql`(${table.status} = 'attached') = (${table.start} is not null)`,
    ),
  ],
);

export type HighlightRow = typeof highlights.$inferSelect;
