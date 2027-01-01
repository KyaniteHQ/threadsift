import { sql } from "drizzle-orm";
import { check, index, integer, primaryKey, sqliteTable, text } from "drizzle-orm/sqlite-core";

import type { DigestId } from "../contract/digest-schema.ts";
import { topics } from "./catalog-tables.ts";
import { items } from "./item-tables.ts";
import { jsonArray } from "./schema-checks.ts";

export const tidyings = sqliteTable(
  "tidyings",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    at: integer("at").notNull(),
    caller: text("caller"),
    steps: text("steps").notNull(),
    undoneAt: integer("undone_at"),
  },
  (table) => [
    check(
      "tidyings_steps_check",
      sql`case when json_valid(${table.steps}) then json_type(${table.steps}) = 'object' else 0 end`,
    ),
  ],
);

export const tidiedItems = sqliteTable(
  "tidied_items",
  {
    tidyingId: integer("tidying_id")
      .notNull()
      .references(() => tidyings.id, { onDelete: "cascade" }),
    itemId: integer("item_id")
      .notNull()
      .references(() => items.id, { onDelete: "cascade" }),
    digestId: integer("digest_id").$type<DigestId>(),
    title: text("title"),
    topicId: integer("topic_id").references(() => topics.id),
    tagIds: text("tag_ids").notNull(),
  },
  (table) => [
    check("tidied_items_tag_ids_check", jsonArray(table.tagIds)),
    primaryKey({ columns: [table.tidyingId, table.itemId] }),
    index("tidied_items_item").on(table.itemId),
  ],
);
