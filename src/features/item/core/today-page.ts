import { and, count, desc, eq, sql } from "drizzle-orm";

import { formatCursor } from "../../../core/contract/item-cursor.ts";
import type { SavedPosition } from "../../../core/contract/item-cursor.ts";
import { PAGE_SIZE, pageTail } from "../../../core/contract/paging.ts";
import { startOfUtcDay } from "../../../core/contract/time-units.ts";
import type { TodayItem } from "../../../core/contract/today-contract.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { heldBatch, isClosed, whileOpen } from "../../../core/kernel/restore-hold.ts";
import { databaseIdentity, digests, items } from "../../../core/kernel/schema.ts";
import { LISTED_ITEM, firstPick, isPick } from "./older-item.ts";
import { savedOn } from "./shelf.ts";

export interface TodayRead {
  readonly items: ReadonlyArray<TodayItem>;
  readonly next: string | null;
  readonly first: {
    readonly saved: number;
    readonly older: TodayItem | null;
    readonly restoring: boolean;
  } | null;
}

export type DayChanged = { readonly kind: "day-changed" };

const DAY_CHANGED: DayChanged = { kind: "day-changed" };

export function isDayChanged(outcome: Readonly<TodayRead | DayChanged>): outcome is DayChanged {
  return outcome === DAY_CHANGED;
}

type ListedRow = Awaited<ReturnType<typeof listed>>[number];

function listed(db: Database) {
  return db.select(LISTED_ITEM).from(items).leftJoin(digests, eq(digests.itemId, items.id));
}

function savedPage(db: Database, day: number, cursor: Readonly<SavedPosition> | null) {
  const after =
    cursor === null
      ? undefined
      : sql`(${items.savedAt}, ${items.id}) < (${cursor.savedAt}, ${cursor.id})`;

  return listed(db)
    .where(and(savedOn(day), after))
    .orderBy(desc(items.savedAt), desc(items.id))
    .limit(PAGE_SIZE + 1);
}

function pickOf(db: Database, day: number) {
  return listed(db).where(isPick(db, day));
}

function noneOn(db: Database) {
  return db
    .select({ day: databaseIdentity.noOlderOn })
    .from(databaseIdentity)
    .where(eq(databaseIdentity.id, 1));
}

type Older = { readonly item: TodayItem | null; readonly restoring: boolean };

function pageOf(rows: ReadonlyArray<ListedRow>) {
  return pageTail(rows, PAGE_SIZE, ({ savedAt, id }) =>
    formatCursor({ sort: "saved-newest", savedAt, id }),
  );
}

async function olderOf(
  db: Database,
  day: number,
  {
    shown,
    noneDay,
  }: Readonly<{ shown: TodayItem | undefined; noneDay: number | null | undefined }>,
): Promise<Older> {
  if (noneDay === day) return { item: null, restoring: false };

  if (shown !== undefined) return { item: shown, restoring: false };

  const written = await whileOpen(() =>
    heldBatch(db, [...firstPick(db, day), pickOf(db, day)] as const),
  );

  if (isClosed(written)) return { item: null, restoring: true };

  return { item: written?.[2][0] ?? null, restoring: false };
}

export async function readToday(
  db: Database,
  cursor: Readonly<SavedPosition> | null,
  now: number,
): Promise<TodayRead | DayChanged> {
  const day = startOfUtcDay(now);

  if (cursor !== null) {
    return cursor.savedAt < day
      ? DAY_CHANGED
      : { ...pageOf(await savedPage(db, day, cursor)), first: null };
  }

  const [rows, [total], [shown], [none]] = await db.batch([
    savedPage(db, day, null),
    db.select({ saved: count() }).from(items).where(savedOn(day)),
    pickOf(db, day),
    noneOn(db),
  ]);

  const older = await olderOf(db, day, { shown, noneDay: none?.day });

  return {
    ...pageOf(rows),
    first: { saved: total?.saved ?? 0, older: older.item, restoring: older.restoring },
  };
}
