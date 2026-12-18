import {
  check,
  integer,
  primaryKey,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";

import type { DigestId } from "../contract/digest-schema.ts";
import { aiTasks } from "./ai-task-tables.ts";
import { items } from "./item-tables.ts";
import { jsonArray } from "./schema-checks.ts";

export const digests = sqliteTable(
  "digests",
  {
    id: integer("id").primaryKey({ autoIncrement: true }).$type<DigestId>(),
    itemId: integer("item_id")
      .notNull()
      .references(() => items.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    summary: text("summary").notNull(),
    keyPoints: text("key_points", { mode: "json" }).$type<ReadonlyArray<string>>().notNull(),
    commentsRead: integer("comments_read"),
    taskId: integer("task_id").references(() => aiTasks.id),
    provider: text("provider"),
    model: text("model"),
    generation: integer("generation").notNull(),
    createdAt: integer("created_at").notNull(),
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
