import { getTableName, is } from "drizzle-orm";
import { SQLiteTable } from "drizzle-orm/sqlite-core";

import * as schema from "../../../core/kernel/schema.ts";

export const SCHEMA_TABLES: ReadonlyMap<string, SQLiteTable> = new Map(
  Object.values(schema).flatMap((value) =>
    is(value, SQLiteTable) ? [[getTableName(value), value] as const] : [],
  ),
);
