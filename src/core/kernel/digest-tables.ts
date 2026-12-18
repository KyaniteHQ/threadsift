import { sql } from "drizzle-orm";
import { check, integer, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

import type { DigestId } from "../contract/digest-schema.ts";
import { aiTasks } from "./ai-task-tables.ts";
import { items } from "./item-tables.ts";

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
    check(
      "digests_key_points_check",
      sql`case when json_valid(${table.keyPoints}) then json_type(${table.keyPoints}) = 'array' else 0 end`,
    ),
  ],
);
