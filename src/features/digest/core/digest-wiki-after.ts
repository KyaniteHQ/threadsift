import { and, eq, sql } from "drizzle-orm";

import type { Database } from "../../../core/kernel/database.ts";
import { opening } from "../../../core/kernel/job-rows.ts";
import { wokenBotWaits } from "../../../core/kernel/job-waiting.ts";
import { providerSet } from "../../../core/kernel/provider-saved.ts";
import { items } from "../../../core/kernel/schema.ts";

export function wikiAfterDigest(db: Database, itemId: number) {
  const now = Date.now();

  return [
    opening(db, {
      kind: "related_pick",
      address: sql`${items.originalUrl}`,
      now,
      where: and(eq(items.id, itemId), providerSet()) ?? sql`0`,
    }),
    wokenBotWaits(db, { moved: { kind: "library" }, now }),
  ];
}
