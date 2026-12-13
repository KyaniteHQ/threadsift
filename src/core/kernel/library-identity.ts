import { sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";

import { LIBRARY_CHANGED_CODE } from "../contract/access-contract.ts";
import type { Database } from "./database.ts";
import { guardHolds, guardedWrites, unlessRefused } from "./guards.ts";
import { isClosed } from "./restore-hold.ts";
import { databaseIdentity } from "./schema.ts";

export type ShownLibrary = string | null;

export const LIBRARY_CHANGED = { kind: LIBRARY_CHANGED_CODE } as const;

export type LibraryChanged = typeof LIBRARY_CHANGED;

export function showsLibrary(shown: ShownLibrary): SQL {
  return shown === null
    ? sql`1`
    : sql`exists (select 1 from ${databaseIdentity} where ${databaseIdentity.value} = ${shown})`;
}

export async function libraryChanged(db: Database, shown: ShownLibrary): Promise<boolean> {
  return shown !== null && !(await guardHolds(db, showsLibrary(shown)));
}

export function libraryRead(db: Database) {
  return db.select({ value: databaseIdentity.value }).from(databaseIdentity);
}

export function readShows(
  shown: ShownLibrary,
  [identity]: ReadonlyArray<Readonly<{ value: string }>>,
): boolean {
  return shown === null || identity?.value === shown;
}

export async function unlessChangedWhileHeld<Outcome>(
  db: Database,
  shown: ShownLibrary,
  outcome: Outcome,
): Promise<Outcome | LibraryChanged> {
  return isClosed(outcome) && (await libraryChanged(db, shown)) ? LIBRARY_CHANGED : outcome;
}

export function isLibraryChanged(outcome: unknown): outcome is LibraryChanged {
  return outcome === LIBRARY_CHANGED;
}

export async function showingLibrary(
  db: Database,
  shown: ShownLibrary,
  writes: ReadonlyArray<BatchItem<"sqlite">>,
): Promise<ReadonlyArray<unknown> | LibraryChanged> {
  const results = await unlessRefused(() =>
    db.batch(guardedWrites(db, showsLibrary(shown), writes)),
  );

  return results === null ? LIBRARY_CHANGED : results.slice(1, -1);
}
