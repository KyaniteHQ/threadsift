import { type SQLWrapper, eq, sql } from "drizzle-orm";
import type { SelectedFields, SQLiteColumn, SQLiteTable } from "drizzle-orm/sqlite-core";

import type { Database } from "./database.ts";

export const DATABASE_NOW = sql<number>`cast((julianday('now') - 2440587.5) * 86400000 as integer)`;

export function amongJson(column: Readonly<SQLWrapper>, json: string) {
  return sql`${column} in (select value from json_each(${json}))`;
}

export function among(column: Readonly<SQLWrapper>, values: readonly (number | string)[]) {
  return amongJson(column, JSON.stringify(values));
}

export function singletonCounter<Fields extends SelectedFields>(
  db: Database,
  table: SQLiteTable & { readonly id: SQLiteColumn },
  fields: Fields,
) {
  return db.select(fields).from(table).where(eq(table.id, 1));
}
