import { and, asc, count, desc, eq, gte, isNull, lt, ne, notExists, or, sql } from "drizzle-orm";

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
import type { Closed } from "../../../core/kernel/restore-hold.ts";
import { digests, items } from "../../../core/kernel/schema.ts";
import { STORES_CONTENT } from "../../../core/kernel/stores-content.ts";

export interface TodayRead {
  readonly items: ReadonlyArray<TodayItem>;
  readonly next: string | null;
  readonly first: { readonly saved: number; readonly older: TodayItem | null } | null;
}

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
    .where(and(olderOnes(day), ne(items.resurfacedOn, day - DAY_MS)))
    .orderBy(asc(items.resurfacedOn), asc(items.savedAt), asc(items.id))
    .limit(1);
}

function recordPick(db: Database, day: number) {
  const picked = db
    .select({ one: sql`1` })
    .from(items)
    .where(eq(items.resurfacedOn, day));

  return db
    .update(items)
    .set({ resurfacedOn: day })
    .where(
      and(
        eq(items.id, sql`coalesce(${neverShown(db, day)}, ${shownLongestAgo(db, day)})`),
        notExists(picked),
      ),
    );
}

async function pickOf(db: Database, day: number): Promise<TodayItem | null> {
  const [row] = await listed(db).where(eq(items.resurfacedOn, day)).limit(1);

  return row ?? null;
}

async function olderItem(db: Database, day: number): Promise<TodayItem | null | Closed> {
  const shown = await pickOf(db, day);

  if (shown !== null) return shown;

  const written = await whileOpen(() => heldBatch(db, [recordPick(db, day)] as const));

  return isClosed(written) ? written : pickOf(db, day);
}

export async function readToday(
  db: Database,
  cursor: Readonly<SavedPosition> | null,
  now: number,
): Promise<TodayRead | Closed> {
  const day = startOfUtcDay(now);
  const page = pageTail(await savedPage(db, day, cursor), PAGE_SIZE, ({ savedAt, id }) =>
    formatCursor({ sort: "saved-newest", savedAt, id }),
  );

  if (cursor !== null) return { ...page, first: null };

  const [older, [total]] = await Promise.all([
    olderItem(db, day),
    db.select({ saved: count() }).from(items).where(savedOn(day)),
  ]);

  return isClosed(older) ? older : { ...page, first: { saved: total?.saved ?? 0, older } };
}
