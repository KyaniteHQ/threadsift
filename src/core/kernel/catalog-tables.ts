import { sql } from "drizzle-orm";
import { check, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

import { topicColor } from "../contract/topic-color.ts";
import { selectById } from "./database.ts";
import type { Database } from "./database.ts";

export const topics = sqliteTable("topics", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  key: text("key").notNull().unique(),
  name: text("name").notNull(),
});

export const TOPIC_COLOR = sql<number>`${topics.id}`.mapWith(topicColor).as("topic_color");

export const tags = sqliteTable("tags", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  key: text("key").notNull().unique(),
  name: text("name").notNull(),
});

export const catalogVersion = sqliteTable(
  "catalog_version",
  {
    id: integer("id").primaryKey(),
    version: integer("version").notNull().default(0),
  },
  (table) => [check("catalog_is_one_row", sql`${table.id} = 1`)],
);

export type CatalogTable = typeof topics | typeof tags;

export function catalogVersionRow(db: Database) {
  return selectById(db.select({ version: catalogVersion.version }), catalogVersion, 1);
}
