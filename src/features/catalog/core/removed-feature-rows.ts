import { eq, or, sql } from "drizzle-orm";

import type { Database } from "../../../core/kernel/database.ts";
import { beforeWrites } from "../../../core/library-hold/change.ts";
import {
  disagreementPins,
  itemsDisagreeProposals,
  logEntries,
  topicPages,
} from "../../../core/schema/schema.ts";

export function overviewsDropped(db: Database, itemId: number) {
  return db
    .delete(topicPages)
    .where(
      sql`exists (select 1 from json_each(${topicPages.builtFrom}) as built where json_extract(built.value, '$.item') = ${itemId})`,
    );
}

export function removedFeatureRowsDropped(db: Database, itemId: number) {
  const { fromItemId, intoItemId } = itemsDisagreeProposals;
  const { lowItemId, highItemId } = disagreementPins;

  return beforeWrites([
    overviewsDropped(db, itemId),
    db.delete(itemsDisagreeProposals).where(or(eq(fromItemId, itemId), eq(intoItemId, itemId))),
    db.delete(disagreementPins).where(or(eq(lowItemId, itemId), eq(highItemId, itemId))),
    db.delete(logEntries).where(eq(logEntries.itemId, itemId)),
  ]);
}
