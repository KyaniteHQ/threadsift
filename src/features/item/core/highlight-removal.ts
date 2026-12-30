import { eq, sql } from "drizzle-orm";

import type { Highlight } from "../../../core/contract/highlight-contract.ts";
import { resultsOf } from "../../../core/kernel/batch-results.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { guardedResults } from "../../../core/kernel/guards.ts";
import {
  LIBRARY_CHANGED,
  libraryRead,
  readShows,
  showsLibrary,
} from "../../../core/library-hold/library-identity.ts";
import type { LibraryChanged, ShownLibrary } from "../../../core/library-hold/library-identity.ts";
import { items } from "../../../core/schema/schema.ts";
import { atNoteRevision, highlightOf, oneHighlight } from "./highlights.ts";
import type { HighlightIds } from "./highlights.ts";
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
  ids: HighlightIds,
  noteRevision: number,
  shown: ShownLibrary,
): Promise<RemovedHighlight> {
  const { itemId, highlightId } = ids;
  const raised = revisionRead(db, itemId);
  const writes = [
    ...highlightsDropped(db, itemId, [highlightId]),
    raised,
    staleCommentParts(db, eq(items.id, itemId)),
  ];
  const removed = await guardedResults(
    db,
    sql`${showsLibrary(shown)} and ${atNoteRevision(ids, noteRevision)}`,
    writes,
  );

  if (removed !== null) {
    const itemRevision = revisionOf(itemId, resultsOf(writes, removed)(raised));

    return { kind: "removed", itemRevision };
  }

  const [[row], identity] = await db.batch([oneHighlight(db, ids), libraryRead(db)]);

  if (!readShows(shown, identity)) return LIBRARY_CHANGED;

  return row === undefined
    ? { kind: "no-highlight" }
    : { kind: "stale", highlight: highlightOf(row) };
}
