import { index, integer, primaryKey, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const libraryChanges = sqliteTable(
  "library_changes",
  {
    seq: integer("seq").primaryKey({ autoIncrement: true }),
    tableName: text("table_name").notNull(),
    rowKey: text("row_key").notNull(),
  },
  (table) => [index("library_changes_table_seq").on(table.tableName, table.seq)],
);

export const restoreChanges = sqliteTable(
  "restore_changes",
  {
    tableName: text("table_name").notNull(),
    rowKey: text("row_key").notNull(),
    pass: integer("pass").notNull(),
  },
  (table) => [primaryKey({ columns: [table.tableName, table.rowKey] })],
);
