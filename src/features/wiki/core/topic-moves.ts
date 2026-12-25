import { and, asc, eq, sql } from "drizzle-orm";
import type { SQLWrapper } from "drizzle-orm";

import type { Database } from "../../../core/kernel/database.ts";
import { among } from "../../../core/kernel/sql-expressions.ts";
import { topicLogMoved } from "../../../core/log/log-writes.ts";
import { items, logEntries, relatedItems } from "../../../core/schema/schema.ts";
import { STALE } from "../../../core/vault-queue/vault-stale.ts";
import { topicItemsMoved } from "../../item/core/item-rows.ts";
import { relatedLinksDropped } from "../../related/core/related-links-dropped.ts";

const MERGE_ITEMS = 500;

interface Linked {
  readonly itemIds: ReadonlyArray<number>;
  readonly entryIds: ReadonlyArray<number>;
}

function firstIds(
  db: Database,
  ids: typeof items.id | typeof logEntries.id,
  owner: Readonly<SQLWrapper>,
  id: number,
) {
  return db
    .select({ id: ids })
    .from(ids.table)
    .where(eq(owner, id))
    .orderBy(asc(ids))
    .limit(MERGE_ITEMS);
}

export async function topicLinked(db: Database, id: number): Promise<Linked> {
  const [moving, logged] = await db.batch([
    firstIds(db, items.id, items.topicId, id),
    firstIds(db, logEntries.id, logEntries.topicId, id),
  ]);

  return { itemIds: moving.map((row) => row.id), entryIds: logged.map((row) => row.id) };
}

export function topicMoves(
  db: Database,
  loser: number,
  survivor: number,
  { itemIds, entryIds }: Readonly<Linked>,
) {
  const moving = and(eq(items.topicId, loser), among(items.id, itemIds)) ?? sql`0`;
  const moved = sql`(select ${items.id} from ${items} where ${moving})`;

  return [
    ...STALE.topicMoved(db, { loser, survivor, moving }),
    ...relatedLinksDropped(
      db,
      sql`${relatedItems.itemId} in ${moved} or ${relatedItems.relatedId} in ${moved}`,
    ),
    topicItemsMoved(db, { loser, survivor, itemIds }),
    topicLogMoved(db, { from: loser, into: survivor, ids: entryIds }),
  ];
}
