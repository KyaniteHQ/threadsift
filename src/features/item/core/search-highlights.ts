import { and, eq } from "drizzle-orm";
import type { SQL } from "drizzle-orm";

import { searchText } from "../../../core/contract/search-terms.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { among } from "../../../core/kernel/sql-expressions.ts";
import { searchParts } from "../../../core/schema/schema.ts";
import type { HighlightRow } from "../../../core/schema/schema.ts";

type HighlightWords = Readonly<Pick<HighlightRow, "exact" | "note">>;

export function highlightWords({ exact, note }: HighlightWords): string {
  return note === null ? exact : `${exact}\n${note}`;
}

export function highlightPartsDropped(db: Database, itemId: number, ids: ReadonlyArray<number>) {
  return db
    .delete(searchParts)
    .where(and(eq(searchParts.itemId, itemId), among(searchParts.highlightId, ids)));
}

export function highlightPartAdded(
  db: Database,
  itemId: number,
  highlightId: number | SQL<number>,
  words: HighlightWords,
) {
  const body = highlightWords(words);

  return db
    .insert(searchParts)
    .values({ itemId, kind: "highlight", body, highlightId, folded: searchText(body) });
}
