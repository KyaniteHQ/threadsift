import { sql } from "drizzle-orm";
import type { SQL, SQLWrapper } from "drizzle-orm";

import type { Database } from "../../../core/kernel/database.ts";
import { onlyWhen } from "../../../core/kernel/sql-expressions.ts";
import { itemRevisions } from "../../../core/schema/schema.ts";
import { ownerOf } from "./thread-store.ts";

export function revisionRaised(db: Database, where: Readonly<SQLWrapper>) {
  return db
    .update(itemRevisions)
    .set({ revision: sql`${itemRevisions.revision} + 1` })
    .where(sql`${where}`);
}

export function revisionRaisedAt(db: Database, normalizedUrl: string, onlyIf: SQL) {
  return revisionRaised(
    db,
    onlyWhen(sql`${itemRevisions.itemId} = ${ownerOf(normalizedUrl).id}`, onlyIf),
  );
}
