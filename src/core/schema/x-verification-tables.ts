import { sql } from "drizzle-orm";
import { check, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

import type { Judged } from "../contract/x-verdict.ts";
import { items } from "./item-tables.ts";

export const xVerifications = sqliteTable(
  "x_verifications",
  {
    itemId: integer("item_id")
      .primaryKey()
      .references(() => items.id, { onDelete: "cascade" }),
    revision: integer("revision").notNull(),
    thread: text("thread").notNull(),
    digest: text("digest"),
    judged: text("judged", { mode: "json" }).$type<Judged>().notNull(),
  },
  (table) => [check("x_verifications_judged_check", sql`json_valid(${table.judged})`)],
);
