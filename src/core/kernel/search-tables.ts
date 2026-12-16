import { sql } from "drizzle-orm";
import { index, integer, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

import { highlights } from "./highlight-tables.ts";
import { items } from "./item-tables.ts";

const SEARCH_PART_KINDS = [
  "title",
  "post-text",
  "digest-title",
  "summary",
  "tags",
  "repository",
  "comment",
  "highlight",
  "note",
] as const;

export type SearchPartKind = (typeof SEARCH_PART_KINDS)[number];

export const searchParts = sqliteTable(
  "search_parts",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    itemId: integer("item_id")
      .notNull()
      .references(() => items.id, { onDelete: "cascade" }),
    kind: text("kind", { enum: SEARCH_PART_KINDS }).notNull(),
    body: text("body").notNull(),
    highlightId: integer("highlight_id").references(() => highlights.id),
    folded: text("folded"),
  },
  (table) => [
    index("search_parts_item").on(table.itemId),
    index("search_parts_pending")
      .on(table.id)
      .where(sql`${table.folded} is null`),
    uniqueIndex("search_parts_highlight").on(table.highlightId),
  ],
);
