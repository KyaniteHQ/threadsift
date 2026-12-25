import { sql } from "drizzle-orm";

import type { Shelf } from "../../../core/contract/shelf-contract.ts";
import { startOfUtcDay } from "../../../core/contract/time-units.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { DATABASE_DAY } from "../../../core/kernel/sql-expressions.ts";
import {
  LIBRARY_CHANGED,
  readShows,
  showsLibrary,
} from "../../../core/library-hold/library-identity.ts";
import type { LibraryChanged, ShownLibrary } from "../../../core/library-hold/library-identity.ts";
import { heldBatch, isClosed, whileOpen } from "../../../core/library-hold/restore-hold.ts";
import { firstPick } from "./older-item.ts";
import { shelfOf, shelfReads } from "./shelf-reads.ts";
import type { ShelfQuery } from "./shelf-reads.ts";

const READS = 3;

export type ShelfUnsettled = { readonly kind: "day-changing" };

const UNSETTLED: ShelfUnsettled = { kind: "day-changing" };

export function isUnsettled(
  outcome: Readonly<Shelf | LibraryChanged | ShelfUnsettled>,
): outcome is ShelfUnsettled {
  return outcome === UNSETTLED;
}

export async function readShelf(
  db: Database,
  query: ShelfQuery,
  shown: ShownLibrary,
  day = startOfUtcDay(Date.now()),
  reads = READS,
): Promise<Shelf | LibraryChanged | ShelfUnsettled> {
  if (reads === 0) return UNSETTLED;

  const read = await db.batch(shelfReads(db, day, query));
  const [[identity], , , older] = read;

  if (identity === undefined || !readShows(shown, [identity])) return LIBRARY_CHANGED;

  if (identity.day !== day) return readShelf(db, query, shown, identity.day, reads - 1);

  if (identity.emptyDay === day || older.length > 0) return shelfOf(day, read);

  const picked = await whileOpen(() =>
    heldBatch(
      db,
      [...firstPick(db, day), ...shelfReads(db, day, query)] as const,
      sql`${showsLibrary(shown)} and ${DATABASE_DAY} = ${day}`,
    ),
  );

  if (isClosed(picked)) return shelfOf(day, read, true);

  if (picked === null) return readShelf(db, query, shown, day, reads - 1);

  const [, , ...reread] = picked;

  return shelfOf(day, reread);
}
