import { eq } from "drizzle-orm";

import { markDigest } from "../../../core/digest-state/digest-marker.ts";
import { digestReplaced } from "../../../core/digest-state/digest-stored.ts";
import { suppliedDropped } from "../../../core/digest-state/supplied-digest.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { items } from "../../../core/schema/schema.ts";
import { STALE } from "../../../core/vault-queue/vault-stale.ts";
import type { keptSelection } from "../../item/core/thread-selection.ts";
import { relatedAfterDigest } from "../../related/core/related-after-digest.ts";
import type { PlacedDigest } from "../../wiki/core/digest-placed.ts";
import { digestIndexed } from "./digest-published.ts";
import { wikiAfterDigest } from "./digest-wiki-after.ts";

interface DigestWriteInput {
  readonly stored: Parameters<typeof digestReplaced>[1];
  readonly placed: Readonly<PlacedDigest>;
  readonly kept: Readonly<Awaited<ReturnType<typeof keptSelection>>>;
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

  return [
    ...relatedAfterDigest(db, published),
    ...placed.writes(itemId, title),
    ...digestReplaced(db, stored),
    ...wikiAfterDigest(db, itemId),
    ...kept.writes,
    ...digestIndexed(db, published, { tagNames: placed.tagNames, comments: kept.bodies }),
    suppliedDropped(db, eq(items.id, itemId)),
    markDigest(db, itemId, null),
    ...STALE.itemChanged(db, eq(items.id, itemId)),
  ];
}
