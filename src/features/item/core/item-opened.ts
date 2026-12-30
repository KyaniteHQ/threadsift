import { and, eq, not, sql } from "drizzle-orm";

import type { Database } from "../../../core/kernel/database.ts";
import {
  LIBRARY_CHANGED,
  showsLibrary,
  unlessChangedWhileHeld,
} from "../../../core/library-hold/library-identity.ts";
import type { LibraryChanged, ShownLibrary } from "../../../core/library-hold/library-identity.ts";
import { heldBatch, whileOpen } from "../../../core/library-hold/restore-hold.ts";
import type { Closed } from "../../../core/library-hold/restore-hold.ts";
import { items } from "../../../core/schema/schema.ts";

export const OPENED =
  sql<boolean>`(${items.readToEnd} or ${items.readingProgress} is not null)`.mapWith(Boolean);

type OpenedItem = { readonly kind: "opened" | "no-item" } | LibraryChanged | Closed;

export async function openItem(db: Database, id: number, shown: ShownLibrary): Promise<OpenedItem> {
  return unlessChangedWhileHeld(db, shown, await whileOpen(() => writtenOpened(db, id, shown)));
}

async function writtenOpened(db: Database, id: number, shown: ShownLibrary): Promise<OpenedItem> {
  const item = eq(items.id, id);
  const written = await heldBatch(
    db,
    [
      db
        .update(items)
        .set({ readToEnd: true })
        .where(and(item, not(OPENED))),
      db.select({ id: items.id }).from(items).where(item),
    ] as const,
    showsLibrary(shown),
  );

  if (written === null) return LIBRARY_CHANGED;

  return { kind: written[1].length === 0 ? "no-item" : "opened" };
}
