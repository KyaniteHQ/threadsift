import { and, eq, sql } from "drizzle-orm";

import { openingItemJob } from "../../../core/jobs/job-rows.ts";
import { wokenBotWaits } from "../../../core/jobs/job-waiting.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { providerSet } from "../../../core/kernel/provider-saved.ts";
import { items } from "../../../core/schema/schema.ts";

export function wikiAfterDigest(db: Database, itemId: number) {
  const now = Date.now();

  return [
    openingItemJob(db, {
      kind: "related_pick",
      now,
      where: and(eq(items.id, itemId), providerSet()) ?? sql`0`,
    }),
    wokenBotWaits(db, { moved: { kind: "library" }, now }),
  ];
}
