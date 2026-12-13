import { asc, eq } from "drizzle-orm";

import type { Database } from "../../../core/kernel/database.ts";
import { currentDigestOn } from "../../../core/kernel/digest-stored.ts";
import { itemTitle } from "../../../core/kernel/item-title.ts";
import { digests, items, relatedItems } from "../../../core/kernel/schema.ts";

export function currentDigestRows(db: Database, itemId: number) {
  return db
    .select({ digest: digests.digest })
    .from(digests)
    .innerJoin(items, currentDigestOn())
    .where(eq(digests.itemId, itemId));
}

export function relatedRows(db: Database, itemId: number) {
  return db
    .select({
      id: items.id,
      title: itemTitle(),
      source: items.source,
      reason: relatedItems.reason,
    })
    .from(relatedItems)
    .innerJoin(items, eq(items.id, relatedItems.relatedId))
    .leftJoin(digests, currentDigestOn())
    .where(eq(relatedItems.itemId, itemId))
    .orderBy(asc(relatedItems.position));
}
