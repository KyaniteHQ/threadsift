import { sql } from "drizzle-orm";

import type { Database } from "../src/core/kernel/database.ts";
import { resolvedFile } from "../src/core/kernel/item-file-objects.ts";

export async function readLocation(db: Database, key: string): Promise<string | null> {
  const [row] = await db.select({ location: resolvedFile(sql`${key}`) }).from(sql`(select 1)`);

  return row?.location ?? null;
}
