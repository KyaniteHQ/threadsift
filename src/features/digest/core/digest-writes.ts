import { eq } from "drizzle-orm";

import { markDigest } from "../../../core/digest-state/digest-marker.ts";
import { suppliedDropped } from "../../../core/digest-state/supplied-digest.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { digests, items } from "../../../core/schema/schema.ts";
import { STALE } from "../../../core/vault-queue/vault-stale.ts";
import type { keptSelection } from "../../item/core/thread-selection.ts";
import { relatedAfterDigest } from "../../related/core/related-after-digest.ts";
import { publishedLinks } from "../../wiki/core/catalog.ts";
import type { CatalogEntries } from "../../wiki/core/catalog.ts";
import { digestIndexed } from "./digest-published.ts";
import { wikiAfterDigest } from "./digest-wiki-after.ts";

interface DigestWriteInput {
  readonly stored: Readonly<Omit<typeof digests.$inferInsert, "id">>;
  readonly entries: CatalogEntries;
  readonly kept: Readonly<Awaited<ReturnType<typeof keptSelection>>>;
  readonly tagNames: ReadonlyArray<string>;
}

export function digestWrites(
  db: Database,
  { stored, entries, kept, tagNames }: Readonly<DigestWriteInput>,
) {
  const { itemId, generation, title, summary } = stored;
  const published = {
    itemId,
    generation,
    title,
    summary,
    topicKey: entries.topic.key,
    tagKeys: entries.tagKeys,
  };

  return [
    ...relatedAfterDigest(db, published),
    ...publishedLinks(db, itemId, entries, title),
    db.delete(digests).where(eq(digests.itemId, itemId)),
    db.insert(digests).values(stored),
    ...wikiAfterDigest(db, itemId),
    ...kept.writes,
    ...digestIndexed(db, published, { tagNames, comments: kept.bodies }),
    suppliedDropped(db, eq(items.id, itemId)),
    markDigest(db, itemId, null),
    ...STALE.itemChanged(db, eq(items.id, itemId)),
  ];
}
