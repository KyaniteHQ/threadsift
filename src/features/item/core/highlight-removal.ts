import { eq, sql } from "drizzle-orm";

import type { Highlight } from "../../../core/contract/highlight-contract.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { guardedWrites, unlessRefused } from "../../../core/kernel/guards.ts";
import {
  LIBRARY_CHANGED,
  libraryRead,
  readShows,
  showsLibrary,
} from "../../../core/library-hold/library-identity.ts";
import type { LibraryChanged, ShownLibrary } from "../../../core/library-hold/library-identity.ts";
import { items } from "../../../core/schema/schema.ts";
import { atNoteRevision, highlightOf, oneHighlight } from "./highlights.ts";
import type { HighlightPlace } from "./highlights.ts";
import { revisionOf, revisionRead } from "./item-revision-read.ts";
import { highlightsDropped } from "./item-withdrawal.ts";
import { staleCommentParts } from "./search-comments.ts";

type RemovedHighlight =
  | { readonly kind: "removed"; readonly itemRevision: number }
  | { readonly kind: "stale"; readonly highlight: Highlight }
  | { readonly kind: "no-highlight" }
  | LibraryChanged;

export async function removeHighlight(
  db: Database,
  place: HighlightPlace,
  noteRevision: number,
  shown: ShownLibrary,
): Promise<RemovedHighlight> {
  const { itemId, highlightId } = place;
  const removed = await unlessRefused(() =>
    db.batch(
      guardedWrites(db, sql`${showsLibrary(shown)} and ${atNoteRevision(place, noteRevision)}`, [
        ...highlightsDropped(db, itemId, [highlightId]),
        revisionRead(db, itemId),
        staleCommentParts(db, eq(items.id, itemId)),
      ] as const),
    ),
  );

  if (removed !== null) {
    const [, , , revised] = removed;

    return { kind: "removed", itemRevision: revisionOf(itemId, revised) };
  }

  const [[row], identity] = await db.batch([oneHighlight(db, place), libraryRead(db)]);

  if (!readShows(shown, identity)) return LIBRARY_CHANGED;

  return row === undefined
    ? { kind: "no-highlight" }
    : { kind: "stale", highlight: highlightOf(row) };
}
