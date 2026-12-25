import { and, eq, sql } from "drizzle-orm";

import { BOOKMARK_IMPORT } from "../../../core/contract/import-contract.ts";
import type {
  BookmarkWindow,
  BookmarkWindowState,
} from "../../../core/contract/import-contract.ts";
import { selectById } from "../../../core/kernel/database.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { heldBatch, isClosed, whileOpen } from "../../../core/library-hold/restore-hold.ts";
import { bookmarkWindow } from "../../../core/schema/schema.ts";

const WINDOW_ID = 1;

export async function readBookmarkWindow(db: Database): Promise<BookmarkWindowState | undefined> {
  const [found] = await selectById(
    db.select({ pages: bookmarkWindow.pages, updatedAt: bookmarkWindow.updatedAt }),
    bookmarkWindow,
    WINDOW_ID,
  );

  return found === undefined
    ? undefined
    : { name: BOOKMARK_IMPORT, cursor: found.pages, updatedAt: found.updatedAt };
}

function windowWrite(db: Database, pages: BookmarkWindow, previousUpdatedAt: number | null) {
  const now = Date.now();

  return previousUpdatedAt === null
    ? db
        .insert(bookmarkWindow)
        .values({ id: WINDOW_ID, pages, createdAt: now, updatedAt: now })
        .onConflictDoNothing()
        .returning({ id: bookmarkWindow.id })
    : db
        .update(bookmarkWindow)
        .set({ pages, updatedAt: sql`max(${now}, ${bookmarkWindow.updatedAt} + 1)` })
        .where(
          and(eq(bookmarkWindow.id, WINDOW_ID), eq(bookmarkWindow.updatedAt, previousUpdatedAt)),
        )
        .returning({ id: bookmarkWindow.id });
}

export async function saveBookmarkWindow(
  db: Database,
  pages: BookmarkWindow,
  previousUpdatedAt: number | null,
): Promise<"saved" | "stale" | "restoring"> {
  const result = await whileOpen(() =>
    heldBatch(db, [windowWrite(db, pages, previousUpdatedAt)] as const),
  );

  if (isClosed(result)) return "restoring";

  return result !== null && result[0].length > 0 ? "saved" : "stale";
}
