import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

import { AiRefusalSchema } from "../contract/ai-contract.ts";
import { topics } from "./catalog-tables.ts";

export const topicPages = sqliteTable("topic_pages", {
  topicId: integer("topic_id")
    .primaryKey()
    .references(() => topics.id),
  overview: text("overview"),
  revision: integer("revision").notNull(),
  builtFrom: text("built_from", { mode: "json" }).notNull(),
  failure: text("failure", {
    enum: ["gave-up", "cut-off", "redirected", "key-needed", ...AiRefusalSchema.options],
  }),
});

export const topicChecks = sqliteTable("topic_checks", {
  topicId: integer("topic_id")
    .primaryKey()
    .references(() => topics.id, { onDelete: "cascade" }),
  members: text("members").notNull(),
});
