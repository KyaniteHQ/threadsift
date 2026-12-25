import { and, eq, exists, sql } from "drizzle-orm";

import type { Database } from "../../../core/kernel/database.ts";
import { guardedWrites, unlessRefused } from "../../../core/kernel/guards.ts";
import { LIBRARY_CHANGED, showsLibrary } from "../../../core/kernel/library-identity.ts";
import type { LibraryChanged, ShownLibrary } from "../../../core/kernel/library-identity.ts";
import { highlights, items, searchParts } from "../../../core/kernel/schema.ts";
import { among } from "../../../core/kernel/sql-expressions.ts";
import { STALE } from "../../../core/kernel/vault-stale.ts";
import { revisionOf, revisionRead } from "./item-revision-read.ts";

export function removalWrites(db: Database, itemId: number, highlightId: number) {
  const target = and(eq(highlights.id, highlightId), eq(highlights.itemId, itemId));
  const held = exists(db.select({ id: highlights.id }).from(highlights).where(target));
  return [
    db
      .delete(searchParts)
      .where(and(eq(searchParts.highlightId, highlightId), eq(searchParts.itemId, itemId))),
    ...STALE.itemChanged(db, sql`${eq(items.id, itemId)} and ${held}`),
    db.delete(highlights).where(target).returning({ id: highlights.id }),
  ] as const;
}

export function itemHighlightsDropped(db: Database, itemId: number) {
  return db.delete(highlights).where(eq(highlights.itemId, itemId));
}

export function highlightsDropped(db: Database, itemId: number, ids: ReadonlyArray<number>) {
  return [
    db
      .delete(searchParts)
      .where(and(eq(searchParts.itemId, itemId), among(searchParts.highlightId, ids))),
    db.delete(highlights).where(and(eq(highlights.itemId, itemId), among(highlights.id, ids))),
  ] as const;
}

export function commentHighlightsDropped(
  db: Database,
  itemId: number,
  commentIds: ReadonlyArray<string>,
) {
  const held = and(eq(highlights.itemId, itemId), among(highlights.commentId, commentIds));

  return [
    db
      .delete(searchParts)
      .where(
        sql`${searchParts.highlightId} in ${db.select({ id: highlights.id }).from(highlights).where(held)}`,
      ),
    db.delete(highlights).where(held),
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
      ] as const),
    ),
  );

  if (results === null) return LIBRARY_CHANGED;

  const [, , , removed, revised] = results;

  return removed.length > 0 ? { itemRevision: revisionOf(itemId, revised) } : null;
}
