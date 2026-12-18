import { eq } from "drizzle-orm";

import type { Database } from "../../../core/kernel/database.ts";
import { markDigest } from "../../../core/kernel/digest-marker.ts";
import { sameKeyedTags } from "../../../core/kernel/digest-tag-keys.ts";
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
  readonly stored: Readonly<Omit<typeof digests.$inferInsert, "id">>;
  readonly entries: CatalogEntries;
  readonly kept: Readonly<KeptSelection>;
  readonly text: Readonly<{ title: string; summary: string }>;
  readonly tagNames: ReadonlyArray<string>;
}

export async function digestWrites(
  db: Database,
  { stored, entries, kept, text, tagNames }: Readonly<DigestWriteInput>,
) {
  const { itemId, generation, title } = stored;

  const keyedAlike = await sameKeyedTags(
    db,
    itemId,
    entries.tags.map(({ name }) => name),
  );

  return [
    ...publishedLinks(db, itemId, entries, title),
    ...replacedTextDigested(db, stored, Date.now(), keyedAlike),
    db.delete(digests).where(eq(digests.itemId, itemId)),
    db.insert(digests).values(stored),
    ...wikiAfterDigest(db, itemId),
    ...selectionWrites(db, { itemId, generation }, kept.ids),
    ...digestPartWrites(db, eq(items.id, itemId), text, tagNames),
    ...commentPartWrites(db, eq(items.id, itemId), kept.bodies),
    db.update(items).set({ pendingDigest: null }).where(eq(items.id, itemId)),
    markDigest(db, itemId, null),
    ...STALE.itemChanged(db, eq(items.id, itemId)),
  ];
}
