import { eq } from "drizzle-orm";

import type { Database } from "../../../core/kernel/database.ts";
import { markDigest } from "../../../core/kernel/digest-marker.ts";
import { digests, items } from "../../../core/kernel/schema.ts";
import { suppliedDropped } from "../../../core/kernel/supplied-digest.ts";
import { STALE } from "../../../core/kernel/vault-stale.ts";
import { replacedTextDigested } from "../../item/core/item-text-replaced.ts";
import { commentPartWrites, digestPartWrites } from "../../item/core/search.ts";
import { selectionWrites } from "../../thread/core/thread-selection.ts";
import { publishedLinks } from "../../wiki/core/catalog.ts";
import type { CatalogEntries } from "../../wiki/core/catalog.ts";
import { wikiAfterDigest } from "./digest-wiki-after.ts";

interface KeptSelection {
  readonly ids: ReadonlyArray<string>;
  readonly bodies: ReadonlyArray<string>;
}

interface DigestWriteInput {
  readonly stored: Readonly<Omit<typeof digests.$inferInsert, "id">>;
  readonly entries: CatalogEntries;
  readonly kept: Readonly<KeptSelection>;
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
    ...replacedTextDigested(db, published, Date.now()),
    ...publishedLinks(db, itemId, entries, title),
    db.delete(digests).where(eq(digests.itemId, itemId)),
    db.insert(digests).values(stored),
    ...wikiAfterDigest(db, itemId),
    ...selectionWrites(db, { itemId, generation }, kept.ids),
    ...digestPartWrites(db, eq(items.id, itemId), { title, summary }, tagNames),
    ...commentPartWrites(db, eq(items.id, itemId), kept.bodies),
    suppliedDropped(db, eq(items.id, itemId)),
    markDigest(db, itemId, null),
    ...STALE.itemChanged(db, eq(items.id, itemId)),
  ];
}
