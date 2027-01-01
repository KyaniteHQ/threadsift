import { sql } from "drizzle-orm";
import { check, integer, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

import { items } from "./item-tables.ts";
import { listed } from "./schema-checks.ts";

const MEDIA_OUTCOMES = ["stored", "failed"] as const;

const MEDIA_ROLES = ["photo", "author-picture"] as const;

export type MediaRole = (typeof MEDIA_ROLES)[number];

export type MediaOutcome = (typeof MEDIA_OUTCOMES)[number];

export const media = sqliteTable(
  "media",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    itemId: integer("item_id")
      .notNull()
      .references(() => items.id, { onDelete: "cascade" }),
    role: text("role", { enum: MEDIA_ROLES }).notNull(),
    sourceUrl: text("source_url").notNull(),
    position: integer("position").notNull(),
    alt: text("alt").notNull(),
    width: integer("width"),
    height: integer("height"),
    outcome: text("outcome", { enum: MEDIA_OUTCOMES }).notNull(),
    fileKey: text("file_key"),
    contentType: text("content_type"),
    size: integer("size"),
  },
  (table) => [
    check("media_outcome_check", sql`${table.outcome} in (${listed(MEDIA_OUTCOMES)})`),
    uniqueIndex("media_item_source").on(table.itemId, table.sourceUrl),
    uniqueIndex("media_file_key").on(table.fileKey),
    check("media_role_check", sql`${table.role} in (${listed(MEDIA_ROLES)})`),
    check(
      "media_stored_has_file",
      sql`(${table.outcome} = 'stored') = (${table.fileKey} is not null and ${table.contentType} is not null and ${table.size} is not null)`,
    ),
  ],
);

export type MediaRow = typeof media.$inferSelect;
