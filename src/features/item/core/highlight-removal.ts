import { and, eq } from "drizzle-orm";

import type { Database } from "../../../core/kernel/database.ts";
import { guardedWrites, unlessRefused } from "../../../core/kernel/guards.ts";
import { LIBRARY_CHANGED, showsLibrary } from "../../../core/library-hold/library-identity.ts";
import type { LibraryChanged, ShownLibrary } from "../../../core/library-hold/library-identity.ts";
import { highlights, items, searchParts } from "../../../core/schema/schema.ts";
import { revisionOf, revisionRead } from "./item-revision-read.ts";
import { staleCommentParts } from "./search-comments.ts";

function removalWrites(db: Database, itemId: number, highlightId: number) {
  const target = and(eq(highlights.id, highlightId), eq(highlights.itemId, itemId));

  return [
    db
      .delete(searchParts)
      .where(and(eq(searchParts.highlightId, highlightId), eq(searchParts.itemId, itemId))),
    db.delete(highlights).where(target).returning({ id: highlights.id }),
  ] as const;
}

export async function removeHighlight(
  db: Database,
  itemId: number,
  highlightId: number,
  shown: ShownLibrary,
): Promise<Readonly<{ itemRevision: number }> | null | LibraryChanged> {
  const results = await unlessRefused(() =>
    db.batch(
      guardedWrites(db, showsLibrary(shown), [
        ...removalWrites(db, itemId, highlightId),
        revisionRead(db, itemId),
        staleCommentParts(db, eq(items.id, itemId)),
      ] as const),
    ),
  );

  if (results === null) return LIBRARY_CHANGED;

  const [, , removed, revised] = results;

  return removed.length > 0 ? { itemRevision: revisionOf(itemId, revised) } : null;
}
