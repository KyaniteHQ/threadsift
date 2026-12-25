import { sql } from "drizzle-orm";
import type { SQLWrapper } from "drizzle-orm";

import type { Database } from "../../../core/kernel/database.ts";
import { itemRevisions } from "../../../core/schema/schema.ts";

export function revisionRaised(db: Database, where: Readonly<SQLWrapper>) {
  return db
    .update(itemRevisions)
    .set({ revision: sql`${itemRevisions.revision} + 1` })
    .where(sql`${where}`);
}
