import { desc, eq } from "drizzle-orm";
import type { BaseSQLiteDatabase, SQLiteColumn, SQLiteTable } from "drizzle-orm/sqlite-core";
import type { SqliteRemoteDatabase } from "drizzle-orm/sqlite-proxy";

export type Database = BaseSQLiteDatabase<"async", unknown> & Pick<SqliteRemoteDatabase, "batch">;

type NumberedTable = SQLiteTable & { readonly id: SQLiteColumn };

export async function newestRun<Table extends NumberedTable>(db: Database, table: Table) {
  const [row] = await db.select().from(table).orderBy(desc(table.id)).limit(1);

  return row ?? null;
}

export async function rowById<Table extends NumberedTable>(db: Database, table: Table, id: number) {
  const [row] = await db.select().from(table).where(eq(table.id, id));

  return row ?? null;
}
