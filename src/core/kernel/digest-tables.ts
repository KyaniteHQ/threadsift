import { integer, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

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
    digest: text("digest").notNull(),
    title: text("title").notNull(),
    topic: text("topic").notNull(),
    taskId: integer("task_id").references(() => aiTasks.id),
    provider: text("provider"),
    model: text("model"),
    generation: integer("generation").notNull(),
    createdAt: integer("created_at").notNull(),
  },
  (table) => [uniqueIndex("digests_item").on(table.itemId)],
);
