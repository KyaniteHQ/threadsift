import { and, eq, sql } from "drizzle-orm";

import type { ImportWrite, StoredCursor } from "../../../core/contract/import-contract.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { showsLibrary } from "../../../core/library-hold/library-identity.ts";
import type { ShownLibrary } from "../../../core/library-hold/library-identity.ts";
import { CLOSED, heldBatch } from "../../../core/library-hold/restore-hold.ts";
import type { Closed } from "../../../core/library-hold/restore-hold.ts";
import { imports } from "../../../core/schema/schema.ts";

function importRead(db: Database, name: string) {
  return db
    .select({ cursor: imports.cursor, updatedAt: imports.updatedAt })
    .from(imports)
    .where(eq(imports.name, name));
}

export async function readImport(db: Database, name: string) {
  const [found] = await importRead(db, name);

  return found;
}

function cursorWrite(db: Database, write: Readonly<ImportWrite>) {
  const { name, cursor } = write;
  const now = Date.now();
  const row = { name, cursor, updatedAt: now };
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
  library: ShownLibrary,
): Promise<StoredCursor | null | Closed> {
  const { name, cursor, previous } = write;
  const outcome = await heldBatch(
    db,
    [cursorWrite(db, write), importRead(db, name)] as const,
    showsLibrary(library),
  );

  if (outcome === null) return CLOSED;

  if (previous === undefined) return { cursor };

  const stored = outcome[1][0];

  return stored === undefined ? null : { cursor: stored.cursor };
}
