import { and, eq, gte, lt, not, sql } from "drizzle-orm";

import { NEW_TODAY_MAX } from "../../../core/contract/shelf-contract.ts";
import type { Shelf, ShelfItem } from "../../../core/contract/shelf-contract.ts";
import { DAY_MS, startOfUtcDay } from "../../../core/contract/time-units.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { LIBRARY_CHANGED, readShows, showsLibrary } from "../../../core/kernel/library-identity.ts";
import type { LibraryChanged, ShownLibrary } from "../../../core/kernel/library-identity.ts";
import { heldBatch, isClosed, whileOpen } from "../../../core/kernel/restore-hold.ts";
import { databaseIdentity, items } from "../../../core/kernel/schema.ts";
import { DATABASE_DAY, among } from "../../../core/kernel/sql-expressions.ts";
import { shownIn } from "./item-filters.ts";
import { ORDER } from "./item-selection.ts";
import { first, firstPick, isPick, shelfItems } from "./older-item.ts";

const READS = 3;

const NEWEST = ORDER["saved-newest"];

export interface ShelfQuery {
  readonly reading: number | null;
  readonly without: ReadonlyArray<number>;
}

export type ShelfUnsettled = { readonly kind: "day-changing" };

const UNSETTLED: ShelfUnsettled = { kind: "day-changing" };

export function isUnsettled(
  outcome: Readonly<Shelf | LibraryChanged | ShelfUnsettled>,
): outcome is ShelfUnsettled {
  return outcome === UNSETTLED;
}

export function savedOn(day: number) {
  return and(gte(items.savedAt, day), lt(items.savedAt, day + DAY_MS));
}

function shelfReads(db: Database, day: number, { reading, without }: ShelfQuery) {
  const wanted = not(among(items.id, without));
  const started = and(shownIn("started"), wanted);
  const remembered = first(db, and(started, eq(items.id, reading ?? 0)), NEWEST);

  return [
    db
      .select({
        value: databaseIdentity.value,
        day: DATABASE_DAY,
        emptyDay: databaseIdentity.noOlderOn,
      })
      .from(databaseIdentity),
    shelfItems(db).where(eq(items.id, sql`coalesce(${remembered}, ${first(db, started, NEWEST)})`)),
    shelfItems(db)
      .where(and(savedOn(day), wanted))
      .orderBy(...NEWEST)
      .limit(NEW_TODAY_MAX + 1),
    shelfItems(db).where(isPick(db, day)),
  ] as const;
}

type Rows = ReadonlyArray<ShelfItem>;

function shelfOf(
  day: number,
  [, [started], today, [older]]: readonly [unknown, Rows, Rows, Rows, ...ReadonlyArray<unknown>],
  restoring = false,
): Shelf {
  const reading = started ?? null;

  return {
    day,
    reading,
    newToday: today.filter(({ id }) => id !== reading?.id).slice(0, NEW_TODAY_MAX),
    older: older ?? null,
    restoring,
  };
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
