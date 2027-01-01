import { desc, eq } from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import type { BatchItem, BatchResponse } from "drizzle-orm/batch";
import type {
  SQLiteAsyncDatabase,
  SQLiteAsyncSelectBuilder,
  SelectedFields,
  SQLiteColumn,
  SQLiteTable,
} from "drizzle-orm/sqlite-core";

type Statement = BatchItem<"sqlite">;

interface Batching {
  batch<Item extends Statement, Batch extends Readonly<[Item, ...Array<Item>]>>(
    batch: Batch,
  ): Promise<BatchResponse<Batch>>;
}

export type Database = SQLiteAsyncDatabase<"async", unknown> & Batching;

type NumberedTable = SQLiteTable & { readonly id: SQLiteColumn };

export async function rowWithHighestId<Table extends NumberedTable>(
  db: Database,
  table: Table,
  which?: SQL,
) {
  const [row] = await db.select().from(table).where(which).orderBy(desc(table.id)).limit(1);

  return row ?? null;
}

export async function rowById<Table extends NumberedTable>(db: Database, table: Table, id: number) {
  const [row] = await selectById<Table, undefined>(db.select(), table, id);

  return row ?? null;
}

export function selectById<Table extends NumberedTable, Fields extends SelectedFields | undefined>(
  select: SQLiteAsyncSelectBuilder<Fields, "async", unknown>,
  table: Table,
  id: number,
) {
  return select.from(table).where(eq(table.id, id));
}

export type RowsOf<Reads extends ReadonlyArray<unknown>> = {
  readonly [Read in keyof Reads]: Awaited<Reads[Read]>;
};
