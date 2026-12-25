import { eq, sql } from "drizzle-orm";
import type { SQL, SQLWrapper } from "drizzle-orm";

import type { Database } from "../../../core/kernel/database.ts";
import { onlyWhen } from "../../../core/kernel/sql-expressions.ts";
import {
  LIBRARY_CHANGED,
  isLibraryChanged,
  libraryRead,
  readShows,
  showsLibrary,
  unlessChangedWhileHeld,
} from "../../../core/library-hold/library-identity.ts";
import type { LibraryChanged, ShownLibrary } from "../../../core/library-hold/library-identity.ts";
import { isClosed, whileOpen } from "../../../core/library-hold/restore-hold.ts";
import type { Closed } from "../../../core/library-hold/restore-hold.ts";
import { itemRevisions, items } from "../../../core/schema/schema.ts";
import { atRevision } from "./item-revision-read.ts";
import { itemRead } from "./item-selection.ts";
import type { ListedItemRow } from "./item-selection.ts";

export type RevisionWrite =
  | { readonly kind: "saved"; readonly item: ListedItemRow }
  | { readonly kind: "item-changed"; readonly item: ListedItemRow }
  | { readonly kind: "no-item" }
  | LibraryChanged
  | Closed;

export function revisionRaised(db: Database, where: Readonly<SQLWrapper>) {
  return db
    .update(itemRevisions)
    .set({ revision: sql`${itemRevisions.revision} + 1` })
    .where(sql`${where}`);
}

export function revisionRaisedAt(db: Database, normalizedUrl: string, onlyIf: SQL) {
  const owner = db
    .select({ id: items.id })
    .from(items)
    .where(eq(items.normalizedUrl, normalizedUrl));

  return revisionRaised(db, onlyWhen(sql`${itemRevisions.itemId} = (${owner})`, onlyIf));
}

export function unchangedSince(id: number, itemRevision: number, shown: ShownLibrary): SQL {
  return sql`${showsLibrary(shown)} and ${atRevision(id, itemRevision)}`;
}

export async function writtenAtRevision(
  db: Database,
  id: number,
  shown: ShownLibrary,
  write: () => Promise<ListedItemRow | null>,
): Promise<RevisionWrite> {
  const written = await unlessChangedWhileHeld(db, shown, await whileOpen(write));

  if (isClosed(written) || isLibraryChanged(written)) return written;

  if (written !== null) return { kind: "saved", item: written };

  const [identity, [item]] = await db.batch([libraryRead(db), itemRead(db, eq(items.id, id))]);

  if (!readShows(shown, identity)) return LIBRARY_CHANGED;

  return item === undefined ? { kind: "no-item" } : { kind: "item-changed", item };
}
