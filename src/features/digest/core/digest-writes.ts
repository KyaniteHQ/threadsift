import { eq } from "drizzle-orm";

import { markDigest } from "../../../core/digest-state/digest-marker.ts";
import { digestReplaced } from "../../../core/digest-state/digest-stored.ts";
import { suppliedDropped } from "../../../core/digest-state/supplied-digest.ts";
import { wokenBotWaits } from "../../../core/jobs/job-waiting.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { sequence, statementsOf, together, written } from "../../../core/library-hold/change.ts";
import { items } from "../../../core/schema/schema.ts";
import type { digests } from "../../../core/schema/schema.ts";
import type { PlacedDigest } from "../../catalog/core/digest-placed.ts";
import type { keptSelection } from "../../item/core/thread-selection.ts";
import { leftOutPostsCleared } from "../../item/core/x-post-rows.ts";
import { relatedAfterDigest } from "../../related/core/related-after-digest.ts";

interface DigestWriteInput {
  readonly stored: Readonly<Omit<typeof digests.$inferSelect, "id">>;
  readonly placed: Readonly<PlacedDigest>;
  readonly kept: ReturnType<typeof keptSelection>;
}

export function digestWrites(db: Database, { stored, placed, kept }: Readonly<DigestWriteInput>) {
  const { itemId, title, keyPoints, fromComments } = stored;

  return statementsOf(
    together({
      related: relatedAfterDigest(db, stored),
      digest: sequence({
        placed: written(placed.writes(itemId)),
        digest: written([leftOutPostsCleared(db, itemId), ...digestReplaced(db, stored)]),
        woken: written([wokenBotWaits(db, { moved: { kind: "library" }, now: Date.now() })]),
        kept: written(
          kept({
            title,
            keyPoints,
            fromComments,
            topicName: placed.topicName,
            tagNames: placed.tagNames,
          }),
        ),
        supplied: written([suppliedDropped(db, eq(items.id, itemId))]),
        marker: written([markDigest(db, itemId, null)]),
      }),
    }),
  );
}
