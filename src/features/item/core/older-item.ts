import { and, asc, desc, eq, exists, isNull, lt, ne, not, or, sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";

import type { OlderSwapRequest, ShelfItem } from "../../../core/contract/shelf-contract.ts";
import { DAY_MS } from "../../../core/contract/time-units.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { holdsNoRow } from "../../../core/kernel/guards.ts";
import { DATABASE_DAY } from "../../../core/kernel/sql-expressions.ts";
import {
  LIBRARY_CHANGED,
  libraryChanged,
  showsLibrary,
} from "../../../core/library-hold/library-identity.ts";
import type { LibraryChanged, ShownLibrary } from "../../../core/library-hold/library-identity.ts";
import { heldBatch, isClosed, whileOpen } from "../../../core/library-hold/restore-hold.ts";
import type { Closed } from "../../../core/library-hold/restore-hold.ts";
import { IS_READ, databaseIdentity, items } from "../../../core/schema/schema.ts";
import { HOLDS_CONTENT } from "./holds-content.ts";
import { ORDER } from "./item-selection.ts";
import { shelfItemOf, shelfItems } from "./shelf-item.ts";

const BY_AGE = ORDER["saved-oldest"];

export function first(db: Database, where: SQL | undefined, order: ReadonlyArray<SQL>) {
  return db
    .select({ id: items.id })
    .from(items)
    .where(where)
    .orderBy(...order)
    .limit(1);
}

function holdsDay(day: number) {
  return and(eq(items.resurfacedOn, day), HOLDS_CONTENT);
}

function isOpenDay(db: Database, day: number) {
  return holdsNoRow(db, databaseIdentity, eq(databaseIdentity.noOlderOn, day));
}

function pick(db: Database, day: number) {
  return first(db, and(holdsDay(day), isOpenDay(db, day)), [desc(items.id)]);
}

export function isPick(db: Database, day: number) {
  return eq(items.id, pick(db, day));
}

function eligible(day: number) {
  return and(lt(items.savedAt, day), HOLDS_CONTENT, not(IS_READ));
}

function notShownTheDayBefore(db: Database, day: number) {
  return sql`coalesce(${first(db, and(eligible(day), isNull(items.resurfacedOn)), BY_AGE)}, ${first(
    db,
    and(eligible(day), lt(items.resurfacedOn, day - DAY_MS)),
    [asc(items.resurfacedOn), ...BY_AGE],
  )})`;
}

function nextAfter(db: Database, day: number, replaced: number) {
  const shownTheDayBefore = and(eligible(day), eq(items.resurfacedOn, day - DAY_MS));
  const place = db
    .select({ savedAt: items.savedAt, id: items.id })
    .from(items)
    .where(eq(items.id, replaced));
  const later = sql`(${items.savedAt}, ${items.id}) > ${place}`;

  return sql`coalesce(${notShownTheDayBefore(db, day)}, ${first(db, and(shownTheDayBefore, later), BY_AGE)}, ${first(db, shownTheDayBefore, BY_AGE)})`;
}

export function firstPick(db: Database, day: number) {
  const free = holdsNoRow(db, items, sql`${holdsDay(day)}`);

  return [
    db
      .update(items)
      .set({ resurfacedOn: day })
      .where(and(eq(items.id, notShownTheDayBefore(db, day)), free, isOpenDay(db, day))),
    db
      .update(databaseIdentity)
      .set({ noOlderOn: day })
      .where(
        and(
          eq(databaseIdentity.id, 1),
          free,
          or(isNull(databaseIdentity.noOlderOn), lt(databaseIdentity.noOlderOn, day)),
        ),
      ),
  ] as const;
}

function swapWrites(db: Database, day: number, replaced: number) {
  const dayBefore = day - DAY_MS;
  const otherHolder = and(eq(items.resurfacedOn, day), ne(items.id, replaced));

  return [
    db.update(items).set({ resurfacedOn: dayBefore }).where(otherHolder),
    db
      .update(items)
      .set({ resurfacedOn: day })
      .where(eq(items.id, nextAfter(db, day, replaced))),
    db
      .update(items)
      .set({ resurfacedOn: dayBefore })
      .where(
        and(
          eq(items.id, replaced),
          exists(
            db
              .select({ one: sql`1` })
              .from(items)
              .where(otherHolder),
          ),
        ),
      ),
  ] as const;
}

export type OlderSwap =
  | { readonly kind: "swapped"; readonly older: ShelfItem }
  | { readonly kind: "older-changed" }
  | LibraryChanged
  | Closed;

export async function swapOlder(
  db: Database,
  { replaces, day }: Readonly<OlderSwapRequest>,
  shown: ShownLibrary,
): Promise<OlderSwap> {
  const swapped = await whileOpen(() =>
    heldBatch(
      db,
      [...swapWrites(db, day, replaces), shelfItems(db).where(isPick(db, day))] as const,
      sql`${showsLibrary(shown)} and ${DATABASE_DAY} = ${day} and ${pick(db, day)} = ${replaces}`,
    ),
  );
  const older = isClosed(swapped) ? undefined : swapped?.[3][0];

  if (older !== undefined) return { kind: "swapped", older: shelfItemOf(older) };

  if (await libraryChanged(db, shown)) return LIBRARY_CHANGED;

  return isClosed(swapped) ? swapped : { kind: "older-changed" };
}
