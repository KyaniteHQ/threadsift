import { sql } from "drizzle-orm";
import {
  check,
  customType,
  integer,
  primaryKey,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";

import { FromCommentsSchema } from "../contract/digest-schema.ts";
import type { DigestId, FromComment } from "../contract/digest-schema.ts";
import { items } from "./item-tables.ts";
import { jsonArray } from "./schema-checks.ts";

const fromCommentsColumn = customType<{
  data: ReadonlyArray<FromComment>;
  driverData: string;
}>({
  dataType: () =>
    "text constraint digests_from_comments_check check (case when json_valid(from_comments) then json_type(from_comments) = 'array' else 0 end)",
  toDriver: (lines) => JSON.stringify(lines),
  fromDriver: (stored) => FromCommentsSchema.parse(JSON.parse(stored)),
});

export const digests = sqliteTable(
  "digests",
  {
    id: integer("id").primaryKey({ autoIncrement: true }).$type<DigestId>(),
    itemId: integer("item_id")
      .notNull()
      .references(() => items.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    keyPoints: text("key_points", { mode: "json" }).$type<ReadonlyArray<string>>().notNull(),
    fromComments: fromCommentsColumn("from_comments")
      .notNull()
      .default(sql`'[]'`),
    commentsRead: integer("comments_read"),
    generation: integer("generation").notNull(),
    createdAt: integer("created_at").notNull(),
    language: text("language"),
    postLanguage: text("post_language"),
  },
  (table) => [
    uniqueIndex("digests_item").on(table.itemId),
    check("digests_key_points_check", jsonArray(table.keyPoints)),
  ],
);

export const digestXPosts = sqliteTable(
  "digest_x_posts",
  {
    itemId: integer("item_id")
      .notNull()
      .references(() => digests.itemId, { onDelete: "cascade" }),
    id: text("id").notNull(),
  },
  (table) => [primaryKey({ columns: [table.itemId, table.id] })],
);
