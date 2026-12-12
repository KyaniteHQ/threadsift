import {
  and,
  asc,
  count,
  desc,
  eq,
  gte,
  isNull,
  lt,
  ne,
  not,
  notExists,
  or,
  sql,
} from "drizzle-orm";

import { formatCursor } from "../../../core/contract/item-cursor.ts";
import type { SavedPosition } from "../../../core/contract/item-cursor.ts";
import { PAGE_SIZE, pageTail } from "../../../core/contract/paging.ts";
import { READING_PROGRESS_MAX } from "../../../core/contract/reading-progress.ts";
import { DAY_MS, startOfUtcDay } from "../../../core/contract/time-units.ts";
import type { TodayItem } from "../../../core/contract/today-contract.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { listedSummary } from "../../../core/kernel/digest-stored.ts";
import { itemTitle } from "../../../core/kernel/item-title.ts";
import { heldBatch, isClosed, whileOpen } from "../../../core/kernel/restore-hold.ts";
import { databaseIdentity, digests, items } from "../../../core/kernel/schema.ts";
import { STORES_CONTENT } from "../../../core/kernel/stores-content.ts";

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
  return db
    .select({
      id: items.id,
      source: items.source,
      savedAt: items.savedAt,
      title: itemTitle(),
      summary: sql<string | null>`nullif(${listedSummary(digests.digest)}, '')`,
    })
    .from(items)
    .leftJoin(digests, eq(digests.itemId, items.id));
}

function savedOn(day: number) {
  return and(gte(items.savedAt, day), lt(items.savedAt, day + DAY_MS));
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

function olderOnes(day: number) {
  return and(
    lt(items.savedAt, day),
    STORES_CONTENT,
    or(isNull(items.readingProgress), lt(items.readingProgress, READING_PROGRESS_MAX)),
  );
}

function neverShown(db: Database, day: number) {
  return db
    .select({ id: items.id })
    .from(items)
    .where(and(olderOnes(day), isNull(items.resurfacedOn)))
    .orderBy(asc(items.savedAt), asc(items.id))
    .limit(1);
}

function shownLongestAgo(db: Database, day: number) {
  return db
    .select({ id: items.id })
    .from(items)
    .where(and(olderOnes(day), lt(items.resurfacedOn, day), ne(items.resurfacedOn, day - DAY_MS)))
    .orderBy(asc(items.resurfacedOn), asc(items.savedAt), asc(items.id))
    .limit(1);
}

function holdingTheDay(db: Database, day: number) {
  return db
    .select({ one: sql`1` })
    .from(items)
    .where(eq(items.resurfacedOn, day));
}

function recordPick(db: Database, day: number) {
  return db
    .update(items)
    .set({ resurfacedOn: day })
    .where(
      and(
        eq(items.id, sql`coalesce(${neverShown(db, day)}, ${shownLongestAgo(db, day)})`),
        notExists(holdingTheDay(db, day)),
      ),
    );
}

function recordNone(db: Database, day: number) {
  return db
    .update(databaseIdentity)
    .set({ noOlderOn: day })
    .where(
      and(
        eq(databaseIdentity.id, 1),
        notExists(holdingTheDay(db, day)),
        or(isNull(databaseIdentity.noOlderOn), lt(databaseIdentity.noOlderOn, day)),
      ),
    );
}

function pickOf(db: Database, day: number) {
  return listed(db)
    .where(and(eq(items.resurfacedOn, day), STORES_CONTENT))
    .orderBy(desc(items.id))
    .limit(1);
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
  if (shown !== undefined) return { item: shown, restoring: false };

  if (noneDay === day) return { item: null, restoring: false };

  const written = await whileOpen(() =>
    heldBatch(db, [
      db
        .update(items)
        .set({ resurfacedOn: null })
        .where(and(eq(items.resurfacedOn, day), not(STORES_CONTENT))),
      recordPick(db, day),
      recordNone(db, day),
    ] as const),
  );

  if (isClosed(written)) return { item: null, restoring: true };

  const [item] = await pickOf(db, day);

  return { item: item ?? null, restoring: false };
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
