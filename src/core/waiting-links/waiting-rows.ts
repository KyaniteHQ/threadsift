import { and, asc, desc, eq, exists, isNull, lt, lte, or, sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";

import type { WaitingState } from "../contract/waiting-contract.ts";
import type { Database } from "../kernel/database.ts";
import { holdsNoRow } from "../kernel/guards.ts";
import { among, inArray } from "../kernel/sql-expressions.ts";
import type { Change } from "../library-hold/change.ts";
import { LIBRARY_CHANGED, libraryRead, showsLibrary } from "../library-hold/library-identity.ts";
import type { LibraryChanged, ShownLibrary } from "../library-hold/library-identity.ts";
import { heldBatch, holdsNoRestore } from "../library-hold/restore-hold.ts";
import { itemAliases, items, waitingLinks } from "../schema/schema.ts";
import { TRIES_END_MS, TRY_LEASE_MS, nextTryOf } from "./waiting-tries.ts";

type DayStart = number | null;

export interface LinkClaim {
  readonly claim: string;
  readonly claimed: ReadonlyMap<string, DayStart>;
  readonly library: ShownLibrary;
}

export interface Unopened {
  readonly normalizedUrl: string;
  readonly leadsTo: string;
  readonly typedUrl: string;
  readonly state: WaitingState;
  readonly addedByToken: number | null;
}

export function tryBegun(db: Database, normalizedUrls: ReadonlyArray<string>): Change<LinkClaim> {
  const claim = crypto.randomUUID();
  const leased = Date.now() + TRY_LEASE_MS;
  const library = libraryRead(db);
  const claimed = db
    .update(waitingLinks)
    .set({
      claim,
      nextTryAt: sql`case when ${waitingLinks.nextTryAt} is not null then ${leased} end`,
    })
    .where(among(waitingLinks.normalizedUrl, normalizedUrls))
    .returning({ normalizedUrl: waitingLinks.normalizedUrl });

  return {
    before: [],
    writes: [library, claimed],
    read: (resultOf) => ({
      claim,
      claimed: new Map(resultOf(claimed).map(({ normalizedUrl }) => [normalizedUrl, null])),
      library: resultOf(library)[0]?.value ?? "",
    }),
  };
}

export function tryStands(
  { claim, claimed, library }: LinkClaim,
  normalizedUrls: ReadonlyArray<string>,
): SQL {
  const mine = [...new Set(normalizedUrls)].filter((key) => claimed.has(key));
  const standing = sql`(select count(*) from ${waitingLinks} where ${waitingLinks.claim} = ${claim} and ${among(waitingLinks.normalizedUrl, mine)}) = ${mine.length}`;

  return mine.length === 0 ? showsLibrary(library) : sql`${showsLibrary(library)} and ${standing}`;
}

export function waitingLinksRemoved(db: Database, normalizedUrls: ReadonlyArray<string>) {
  return db.delete(waitingLinks).where(among(waitingLinks.normalizedUrl, normalizedUrls));
}

export function storedUnopened(db: Database, trying: LinkClaim, links: ReadonlyArray<Unopened>) {
  const now = Date.now();
  const rows = links.map((link) => {
    const tried = link.state !== "unopened";
    const dayStartedAt = tried ? (trying.claimed.get(link.normalizedUrl) ?? now) : null;

    return {
      ...link,
      dayStartedAt,
      lastTriedAt: tried ? now : null,
      nextTryAt: nextTryOf(link.state, dayStartedAt, now),
      claimed: trying.claimed.has(link.normalizedUrl) ? 1 : 0,
    };
  });
  const cell = <Value>(name: keyof (typeof rows)[number], column: string) =>
    sql<Value>`json_extract(link.value, ${`$.${name}`})`.as(column);
  const key = sql`json_extract(link.value, '$.normalizedUrl')`;
  const leadsTo = sql`json_extract(link.value, '$.leadsTo')`;
  const standing = db
    .select({ one: sql`1` })
    .from(waitingLinks)
    .where(and(eq(waitingLinks.normalizedUrl, key), eq(waitingLinks.claim, trying.claim)));

  return db
    .insert(waitingLinks)
    .select(
      db
        .select({
          normalizedUrl: cell<string>("normalizedUrl", "normalized_url"),
          typedUrl: cell<string>("typedUrl", "typed_url"),
          state: cell<WaitingState>("state", "state"),
          dayStartedAt: cell<number | null>("dayStartedAt", "day_started_at"),
          lastTriedAt: cell<number | null>("lastTriedAt", "last_tried_at"),
          nextTryAt: cell<number | null>("nextTryAt", "next_try_at"),
          claim: sql<null>`null`.as("claim"),
          addedByToken: cell<number | null>("addedByToken", "added_by_token"),
        })
        .from(sql`json_each(${JSON.stringify(rows)}) as link`)
        .where(
          and(
            holdsNoRow(
              db,
              items,
              or(eq(items.normalizedUrl, key), eq(items.normalizedUrl, leadsTo)) ?? key,
            ),
            holdsNoRow(db, itemAliases, eq(itemAliases.normalizedUrl, key)),
            or(sql`json_extract(link.value, '$.claimed') = 0`, exists(standing)),
          ),
        ),
    )
    .onConflictDoUpdate({
      target: waitingLinks.normalizedUrl,
      set: {
        typedUrl: sql`excluded.typed_url`,
        state: sql`excluded.state`,
        dayStartedAt: sql`excluded.day_started_at`,
        lastTriedAt: sql`coalesce(excluded.last_tried_at, ${waitingLinks.lastTriedAt})`,
        nextTryAt: sql`excluded.next_try_at`,
        claim: null,
        addedByToken: sql`excluded.added_by_token`,
      },
      setWhere: eq(waitingLinks.claim, trying.claim),
    })
    .returning({ normalizedUrl: waitingLinks.normalizedUrl });
}

const NEWEST_FIRST = desc(sql`rowid`);

export function waitingRead(db: Database) {
  return db
    .select({
      url: waitingLinks.typedUrl,
      state: waitingLinks.state,
      lastTriedAt: waitingLinks.lastTriedAt,
      nextTryAt: waitingLinks.nextTryAt,
    })
    .from(waitingLinks)
    .orderBy(NEWEST_FIRST);
}

export async function waitingStateAt(
  db: Database,
  normalizedUrl: string,
): Promise<WaitingState | null> {
  const [found] = await db
    .select({ state: waitingLinks.state })
    .from(waitingLinks)
    .where(eq(waitingLinks.normalizedUrl, normalizedUrl));

  return found?.state ?? null;
}

export async function removeWaitingLink(
  db: Database,
  normalizedUrl: string,
  shown: ShownLibrary,
): Promise<LibraryChanged | null> {
  const removed = await heldBatch(
    db,
    [waitingLinksRemoved(db, [normalizedUrl])] as const,
    showsLibrary(shown),
  );

  return removed === null ? LIBRARY_CHANGED : null;
}

interface Tokens {
  readonly gone: SQL;
  readonly haveRoom: SQL;
}

export async function dueTries(db: Database, { gone, haveRoom }: Tokens, limit: number) {
  const now = Date.now();
  const claim = crypto.randomUUID();
  const { addedByToken, dayStartedAt, nextTryAt, normalizedUrl, state } = waitingLinks;
  const dayIsOver = and(eq(state, "unreached"), lt(dayStartedAt, now - TRIES_END_MS));
  const due = db
    .select({ normalizedUrl })
    .from(waitingLinks)
    .where(and(lte(nextTryAt, now), or(isNull(addedByToken), haveRoom)))
    .orderBy(asc(nextTryAt))
    .limit(limit);
  const [, links] = await db.batch([
    db
      .update(waitingLinks)
      .set({ nextTryAt: null })
      .where(and(lte(nextTryAt, now), or(gone, dayIsOver), holdsNoRestore(db))),
    db
      .update(waitingLinks)
      .set({ claim, nextTryAt: now + TRY_LEASE_MS })
      .where(and(inArray(normalizedUrl, due), holdsNoRestore(db)))
      .returning(),
  ]);
  const claimed = new Map(links.map((link) => [link.normalizedUrl, link.dayStartedAt]));

  return { links, trying: { claim, claimed, library: null } satisfies LinkClaim };
}

export async function dueAgain(
  db: Database,
  { claim }: LinkClaim,
  normalizedUrls: ReadonlyArray<string>,
): Promise<void> {
  await heldBatch(db, [
    db
      .update(waitingLinks)
      .set({ claim: null, nextTryAt: Date.now() })
      .where(and(eq(waitingLinks.claim, claim), among(waitingLinks.normalizedUrl, normalizedUrls))),
  ] as const);
}
