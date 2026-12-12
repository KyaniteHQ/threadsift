import { eq } from "drizzle-orm";

import type { Database } from "../../../core/kernel/database.ts";
import { markDigest } from "../../../core/kernel/digest-marker.ts";
import { digests, items } from "../../../core/kernel/schema.ts";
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
  readonly stored: Readonly<typeof digests.$inferSelect>;
  readonly entries: CatalogEntries;
  readonly kept: Readonly<KeptSelection>;
}

export function digestWrites(db: Database, { stored, entries, kept }: Readonly<DigestWriteInput>) {
  const { itemId, generation, title } = stored;

  return [
    ...publishedLinks(db, itemId, entries, title),
    ...replacedTextDigested(db, { itemId, generation, now: Date.now() }),
    db.insert(digests).values(stored).onConflictDoUpdate({ target: digests.itemId, set: stored }),
    ...wikiAfterDigest(db, itemId),
    ...selectionWrites(db, { itemId, generation }, kept.ids),
    ...digestPartWrites(db, eq(items.id, itemId)),
    ...commentPartWrites(db, eq(items.id, itemId), kept.bodies),
    db.update(items).set({ pendingDigest: null }).where(eq(items.id, itemId)),
    markDigest(db, itemId, null),
    ...STALE.itemChanged(db, eq(items.id, itemId)),
  ];
}
