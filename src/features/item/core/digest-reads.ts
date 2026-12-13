import { asc, eq } from "drizzle-orm";

import type { Database } from "../../../core/kernel/database.ts";
import { digestOn } from "../../../core/kernel/digest-stored.ts";
import type { DigestRule } from "../../../core/kernel/digest-stored.ts";
import { itemTitle } from "../../../core/kernel/item-title.ts";
import { digests, items, relatedItems } from "../../../core/kernel/schema.ts";

export function digestRows(db: Database, itemId: number, rule: DigestRule) {
  return db
    .select({ digest: digests.digest })
    .from(digests)
    .innerJoin(items, digestOn(rule))
    .where(eq(digests.itemId, itemId));
}

export function relatedRows(db: Database, itemId: number, rule: DigestRule) {
  return db
    .select({
      id: items.id,
      title: itemTitle(),
      source: items.source,
      reason: relatedItems.reason,
    })
    .from(relatedItems)
    .innerJoin(items, eq(items.id, relatedItems.relatedId))
    .leftJoin(digests, digestOn(rule))
    .where(eq(relatedItems.itemId, itemId))
    .orderBy(asc(relatedItems.position));
}
