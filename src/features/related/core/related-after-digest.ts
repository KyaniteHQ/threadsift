import { and, eq, exists, sql } from "drizzle-orm";

import { digestGenerationBy } from "../../../core/digest-state/digest-stored.ts";
import { openingItemJob } from "../../../core/jobs/job-rows.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { providerSet } from "../../../core/kernel/provider-saved.ts";
import { beforeWrites } from "../../../core/library-hold/change.ts";
import { digests, items } from "../../../core/schema/schema.ts";
import { linkedWith, reasonsOutdated, relatedRowsDropped } from "./related-links-dropped.ts";

export function relatedAfterDigest(
  db: Database,
  {
    itemId,
    generation,
    title,
    keyPoints,
  }: Readonly<Pick<typeof digests.$inferSelect, "itemId" | "generation" | "title" | "keyPoints">>,
) {
  const firstOfText = sql`${digestGenerationBy(itemId, "stored")} is not ${generation}`;
  const saysTheSame = exists(
    db
      .select({ one: sql`1` })
      .from(digests)
      .where(
        and(eq(digests.itemId, itemId), eq(digests.title, title), eq(digests.keyPoints, keyPoints)),
      ),
  );
  const isNews = sql`(${firstOfText} or not ${saysTheSame})`;

  return beforeWrites([
    relatedRowsDropped(db, and(linkedWith(itemId), firstOfText)),
    reasonsOutdated(db, and(linkedWith(itemId), isNews)),
    openingItemJob(db, {
      kind: "related_pick",
      now: Date.now(),
      where: and(eq(items.id, itemId), isNews, providerSet()) ?? sql`0`,
    }),
  ]);
}
