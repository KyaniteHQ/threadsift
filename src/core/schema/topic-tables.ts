import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

import { OVERVIEW_FAILURES } from "../contract/topic-overview-contract.ts";
import type { BuiltFrom } from "../contract/topic-overview-contract.ts";
import { topics } from "./catalog-tables.ts";

export const topicPages = sqliteTable("topic_pages", {
  topicId: integer("topic_id")
    .primaryKey()
    .references(() => topics.id),
  overview: text("overview"),
  revision: integer("revision").notNull(),
  builtFrom: text("built_from", { mode: "json" }).$type<BuiltFrom>().notNull(),
  failure: text("failure", { enum: OVERVIEW_FAILURES }),
  updatedAt: integer("updated_at").notNull(),
});

export const topicChecks = sqliteTable("topic_checks", {
  topicId: integer("topic_id")
    .primaryKey()
    .references(() => topics.id, { onDelete: "cascade" }),
  members: text("members").notNull(),
  checkedAt: integer("checked_at").notNull(),
});
