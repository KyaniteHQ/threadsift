import { and, eq, sql } from "drizzle-orm";

import { BOOKMARK_IMPORT } from "../../../core/contract/import-contract.ts";
import type {
  BookmarkWindow,
  ImportCursor,
  ImportWrite,
} from "../../../core/contract/import-contract.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { heldBatch, isClosed, whileOpen } from "../../../core/kernel/restore-hold.ts";
import type { Closed } from "../../../core/kernel/restore-hold.ts";
import { imports } from "../../../core/kernel/schema.ts";

export async function readImport(db: Database, name: string) {
  const [found] = await db
    .select({ name: imports.name, cursor: imports.cursor, updatedAt: imports.updatedAt })
    .from(imports)
    .where(eq(imports.name, name));

  return found;
}

function cursorWrite(db: Database, write: Readonly<ImportWrite>) {
  const { name, cursor } = write;
  const now = Date.now();
  const row = { name, cursor, createdAt: now, updatedAt: now };
  const moved = { cursor, updatedAt: sql`max(${now}, ${imports.updatedAt} + 1)` };

  if (!("previousUpdatedAt" in write)) {
    return write.previous === null
      ? db.insert(imports).values(row).onConflictDoNothing()
      : db.insert(imports).values(row).onConflictDoUpdate({ target: imports.name, set: moved });
  }

  return db
    .update(imports)
    .set(moved)
    .where(
      and(
        eq(imports.name, name),
        eq(imports.cursor, write.previous),
        eq(imports.updatedAt, write.previousUpdatedAt),
      ),
    );
}

export async function saveImport(
  db: Database,
  write: Readonly<ImportWrite>,
): Promise<ImportCursor | null | Closed> {
  const outcome = await whileOpen(() => heldBatch(db, [cursorWrite(db, write)] as const));
  if (isClosed(outcome)) return outcome;

  const { name, cursor, previous } = write;

  if (previous === undefined) return { name, cursor };

  const stored = await readImport(db, name);

  return stored === undefined ? null : { name, cursor: stored.cursor };
}

export async function saveBookmarkMarker(
  db: Database,
  cursor: BookmarkWindow,
  previousUpdatedAt: number | null,
): Promise<"saved" | "stale" | "restoring"> {
  const stored = await readImport(db, BOOKMARK_IMPORT);
  if ((stored?.updatedAt ?? null) !== previousUpdatedAt) return "stale";
  const guard =
    stored === undefined
      ? { previous: null }
      : { previous: stored.cursor, previousUpdatedAt: stored.updatedAt };
  const write = cursorWrite(db, { name: BOOKMARK_IMPORT, cursor, ...guard });
  const result = await whileOpen(() => heldBatch(db, [write.returning()] as const));
  if (isClosed(result)) return "restoring";
  return result !== null && result[0].length > 0 ? "saved" : "stale";
}
