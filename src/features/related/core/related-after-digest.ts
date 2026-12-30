import { and, eq, sql } from "drizzle-orm";

import { digestGenerationBy } from "../../../core/digest-state/digest-stored.ts";
import { openingItemJob } from "../../../core/jobs/job-rows.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { providerSet } from "../../../core/kernel/provider-saved.ts";
import { beforeWrites } from "../../../core/library-hold/change.ts";
import { items } from "../../../core/schema/schema.ts";
import type { digests } from "../../../core/schema/schema.ts";
import { linkedWith, relatedRowsDropped } from "./related-links-dropped.ts";

export function relatedAfterDigest(
  db: Database,
  { itemId, generation }: Readonly<Pick<typeof digests.$inferSelect, "itemId" | "generation">>,
) {
  const firstOfText = sql`${digestGenerationBy(itemId, "stored")} is not ${generation}`;

  return beforeWrites([
    relatedRowsDropped(db, and(linkedWith(itemId), firstOfText)),
    openingItemJob(db, {
      kind: "related_pick",
      now: Date.now(),
      where: and(eq(items.id, itemId), firstOfText, providerSet()) ?? sql`0`,
    }),
  ]);
}
