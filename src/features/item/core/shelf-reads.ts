import { and, eq, gte, lt, not, sql } from "drizzle-orm";

import { NEW_TODAY_MAX } from "../../../core/contract/shelf-contract.ts";
import type { Shelf } from "../../../core/contract/shelf-contract.ts";
import { DAY_MS } from "../../../core/contract/time-units.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { databaseIdentity, items } from "../../../core/kernel/schema.ts";
import { DATABASE_DAY, among } from "../../../core/kernel/sql-expressions.ts";
import { shownIn } from "./item-filters.ts";
import { ORDER } from "./item-selection.ts";
import { first, isPick } from "./older-item.ts";
import { shelfItemOf, shelfItems } from "./shelf-item.ts";
import type { ShelfRow } from "./shelf-item.ts";

const NEWEST = ORDER["saved-newest"];

export interface ShelfQuery {
  readonly reading: number | null;
  readonly without: ReadonlyArray<number>;
}

function savedOn(day: number) {
  return and(gte(items.savedAt, day), lt(items.savedAt, day + DAY_MS));
}

export function shelfReads(db: Database, day: number, { reading, without }: ShelfQuery) {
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

type Rows = ReadonlyArray<ShelfRow>;

export function shelfOf(
  day: number,
  [, [started], today, [older]]: readonly [unknown, Rows, Rows, Rows, ...ReadonlyArray<unknown>],
  restoring = false,
): Shelf {
  const newToday = today.filter(({ id }) => id !== started?.id).slice(0, NEW_TODAY_MAX);

  return {
    day,
    reading: started === undefined ? null : shelfItemOf(started),
    newToday: newToday.map((row) => shelfItemOf(row)),
    older: older === undefined ? null : shelfItemOf(older),
    restoring,
  };
}
