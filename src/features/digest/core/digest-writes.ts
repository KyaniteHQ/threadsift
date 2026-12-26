import { eq, and, sql } from "drizzle-orm";

import { markDigest } from "../../../core/digest-state/digest-marker.ts";
import { digestReplaced } from "../../../core/digest-state/digest-stored.ts";
import { suppliedDropped } from "../../../core/digest-state/supplied-digest.ts";
import { openingItemJob } from "../../../core/jobs/job-rows.ts";
import { wokenBotWaits } from "../../../core/jobs/job-waiting.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { providerSet } from "../../../core/kernel/provider-saved.ts";
import { sequence, statementsOf, together, written } from "../../../core/library-hold/change.ts";
import { items } from "../../../core/schema/schema.ts";
import { STALE } from "../../../core/vault-queue/vault-stale.ts";
import type { keptSelection } from "../../item/core/thread-selection.ts";
import { relatedAfterDigest } from "../../related/core/related-after-digest.ts";
import type { PlacedDigest } from "../../wiki/core/digest-placed.ts";

function wikiAfterDigest(db: Database, itemId: number) {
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

interface DigestWriteInput {
  readonly stored: Parameters<typeof digestReplaced>[1];
  readonly placed: Readonly<PlacedDigest>;
  readonly kept: Awaited<ReturnType<typeof keptSelection>>;
}

export function digestWrites(db: Database, { stored, placed, kept }: Readonly<DigestWriteInput>) {
  const { itemId, generation, title, summary } = stored;
  const published = {
    itemId,
    generation,
    title,
    summary,
    topicKey: placed.topicKey,
    tagKeys: placed.tagKeys,
  };

  return statementsOf(
    together({
      related: relatedAfterDigest(db, published),
      digest: sequence({
        placedAgainstOldDigest: written(placed.writes(itemId, title)),
        digest: written(digestReplaced(db, stored)),
        wiki: written(wikiAfterDigest(db, itemId)),
        kept: written(kept({ title, summary, tagNames: placed.tagNames })),
        supplied: written([suppliedDropped(db, eq(items.id, itemId))]),
        marker: written([markDigest(db, itemId, null)]),
        vault: written(STALE.itemChanged(db, eq(items.id, itemId))),
      }),
    }),
  );
}
