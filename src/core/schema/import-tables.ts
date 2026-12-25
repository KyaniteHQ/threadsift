import { sql } from "drizzle-orm";
import { check, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

import { BOOKMARK_PAGES, BOOKMARK_WINDOW_MAX } from "../contract/import-contract.ts";
import { literal } from "./schema-checks.ts";

export const imports = sqliteTable("imports", {
  name: text("name").primaryKey(),
  cursor: text("cursor").notNull(),
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull(),
});

export const bookmarkWindow = sqliteTable(
  "bookmark_window",
  {
    id: integer("id").primaryKey(),
    pages: text("pages").notNull(),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (table) => [
    check("bookmark_window_is_one_row", sql`${table.id} = 1`),
    check(
      "bookmark_window_pages",
      sql`length(${table.pages}) between 1 and ${sql.raw(String(BOOKMARK_WINDOW_MAX))}
        and ${table.pages} not glob ${literal("*[^0-9,;]*")}
        and ${table.pages} not glob ${literal("[,;]*")}
        and ${table.pages} not glob ${literal("*[,;]")}
        and ${table.pages} not glob ${literal("*[,;][,;]*")}
        and length(${table.pages}) - length(replace(${table.pages}, ';', '')) < ${sql.raw(String(BOOKMARK_PAGES))}`,
    ),
  ],
);
