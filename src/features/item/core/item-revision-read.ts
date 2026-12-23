import { eq, sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";

import type { Database } from "../../../core/kernel/database.ts";
import { itemRevisions } from "../../../core/kernel/schema.ts";

export function revisionRead(db: Database, itemId: number) {
  return db
    .select({ revision: itemRevisions.revision })
    .from(itemRevisions)
    .where(eq(itemRevisions.itemId, itemId));
}

export function atRevision(itemId: number, revision: number): SQL {
  return sql`exists (select 1 from ${itemRevisions} where ${itemRevisions.itemId} = ${itemId} and ${itemRevisions.revision} = ${revision})`;
}

export function revisionOf(
  itemId: number,
  [row]: ReadonlyArray<Readonly<{ revision: number }>>,
): number {
  if (row === undefined) throw new Error(`Item ${String(itemId)} has no revision`);

  return row.revision;
}
