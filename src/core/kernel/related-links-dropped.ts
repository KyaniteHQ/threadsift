import { sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";

import type { Database } from "./database.ts";
import { items, relatedItems } from "./schema.ts";
import { STALE } from "./vault-stale.ts";

export function relatedLinksDropped(db: Database, dropped: SQL) {
  return [
    ...STALE.itemChanged(
      db,
      sql`${items.id} in (select ${relatedItems.itemId} from ${relatedItems} where ${dropped})`,
    ),
    db.delete(relatedItems).where(dropped),
  ] as const;
}
