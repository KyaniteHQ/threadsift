import {
  and,
  asc,
  count,
  desc,
  eq,
  exists,
  isNotNull,
  isNull,
  lt,
  lte,
  not,
  notExists,
  or,
  sql,
} from "drizzle-orm";
import type { SQL, SQLWrapper } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";

import { itemAddressFor } from "../contract/link-place.ts";
import { spellingsOf } from "../contract/link-spellings.ts";
import { keyWithoutRoute, parseLink } from "../contract/links.ts";
import { PAGE_SIZE, pageTail } from "../contract/paging.ts";
import type { WaitingLink, WaitingPage, WaitingState } from "../contract/waiting-contract.ts";
import type { Database } from "../kernel/database.ts";
import { holdsNoRow } from "../kernel/guards.ts";
import { heldSpellings, spellsOneOf } from "../kernel/link-naming.ts";
import { among, inArray } from "../kernel/sql-expressions.ts";
import type { Change } from "../library-hold/change.ts";
import { LIBRARY_CHANGED, libraryRead, showsLibrary } from "../library-hold/library-identity.ts";
import type { LibraryChanged, ShownLibrary } from "../library-hold/library-identity.ts";
import { heldBatch, holdsNoRestore } from "../library-hold/restore-hold.ts";
import { agentTokens, itemAliases, waitingLinks } from "../schema/schema.ts";
import { TRIES_END_MS, TRY_LEASE_MS, nextTryOf } from "./waiting-tries.ts";

const corrected = alias(waitingLinks, "corrected");

type DayStart = number | null;

export interface LinkClaim {
  readonly claim: string;
  readonly claimed: ReadonlyMap<string, DayStart>;
  readonly storedKeys: ReadonlyMap<string, string>;
  readonly library: ShownLibrary;
}

export interface Unopened {
  readonly normalizedUrl: string;
  readonly leadsTo: string;
  readonly typedUrl: string;
  readonly state: WaitingState;
  readonly addedByToken: number | null;
}

type StoredRow = Readonly<Pick<typeof waitingLinks.$inferSelect, "normalizedUrl" | "typedUrl">>;

function claimedKeys(rows: ReadonlyArray<StoredRow & { readonly dayStartedAt?: DayStart }>) {
  return {
    claimed: new Map(rows.map((row) => [row.normalizedUrl, row.dayStartedAt ?? null])),
    storedKeys: new Map(
      rows.map(({ typedUrl, normalizedUrl }) => [parseLink(typedUrl).normalizedUrl, normalizedUrl]),
    ),
  };
}

export function waitingKeyOf({ storedKeys }: LinkClaim, normalizedUrl: string): string {
  return storedKeys.get(normalizedUrl) ?? normalizedUrl;
}

function waitsFor(addresses: ReadonlyArray<string>): SQL {
  const keys = addresses.map((address) => parseLink(address).normalizedUrl);
  const routed = addresses.filter((address, at) => keyWithoutRoute(address) !== keys[at]);
  const exact = among(waitingLinks.normalizedUrl, keys);

  if (routed.length === 0) return exact;

  const oldKeys = routed.map((address) => keyWithoutRoute(address));
  const typed = routed.map((address) => itemAddressFor(address, "owner"));

  return sql`(${exact} or (${among(waitingLinks.normalizedUrl, oldKeys)} and ${among(waitingLinks.typedUrl, typed)}))`;
}

export function tryBegun(db: Database, addresses: ReadonlyArray<string>): Change<LinkClaim> {
  const claim = crypto.randomUUID();
  const leased = Date.now() + TRY_LEASE_MS;
  const library = libraryRead(db);
  const claimed = db
    .update(waitingLinks)
    .set({
      claim,
      nextTryAt: sql`case when ${waitingLinks.nextTryAt} is not null then ${leased} end`,
    })
    .where(waitsFor(addresses))
    .returning({ normalizedUrl: waitingLinks.normalizedUrl, typedUrl: waitingLinks.typedUrl });

  return {
    before: [],
    writes: [library, claimed],
    read: (resultOf) => ({
      claim,
      ...claimedKeys(resultOf(claimed)),
      library: resultOf(library)[0]?.value ?? "",
    }),
  };
}

export function tryStands(trying: LinkClaim, normalizedUrls: ReadonlyArray<string>): SQL {
  const { claim, claimed, library } = trying;
  const keys = normalizedUrls.map((key) => waitingKeyOf(trying, key));
  const mine = [...new Set(keys)].filter((key) => claimed.has(key));
  const standing = sql`(select count(*) from ${waitingLinks} where ${waitingLinks.claim} = ${claim} and ${among(waitingLinks.normalizedUrl, mine)}) = ${mine.length}`;

  return mine.length === 0 ? showsLibrary(library) : sql`${showsLibrary(library)} and ${standing}`;
}

export function waitingLinksRemoved(db: Database, addresses: ReadonlyArray<string>) {
  return db.delete(waitingLinks).where(waitsFor(addresses));
}

interface SavedLink {
  readonly normalizedUrl: string;
  readonly originalUrl: string;
}

export function waitingLinksSaved(db: Database, saved: ReadonlyArray<SavedLink>) {
  const sent = waitsFor(saved.map(({ originalUrl }) => originalUrl));
  const pages = spellsOneOf(
    [waitingLinks.normalizedUrl, waitingLinks.leadsTo],
    saved.map(({ normalizedUrl }) => normalizedUrl),
  );

  return db.delete(waitingLinks).where(or(sent, pages));
}

export function waitingLinkReplaced(
  db: Database,
  trying: LinkClaim,
  { old, replacement, mark }: Readonly<{ old: string; replacement: string; mark: string }>,
) {
  const key = waitingKeyOf(trying, parseLink(replacement).normalizedUrl);
  const placed = db
    .select({ one: sql`1` })
    .from(corrected)
    .where(and(eq(corrected.normalizedUrl, key), eq(corrected.claim, mark)));

  return db.delete(waitingLinks).where(and(waitsFor([old]), exists(placed)));
}

export function storedUnopened(
  db: Database,
  trying: LinkClaim,
  links: ReadonlyArray<Unopened>,
  mark: string,
) {
  const now = Date.now();
  const rows = links.map((link) => {
    const tried = link.state !== "unopened";
    const dayStartedAt = tried ? (trying.claimed.get(link.normalizedUrl) ?? now) : null;

    return {
      ...link,
      leadsTo: link.leadsTo === parseLink(link.typedUrl).normalizedUrl ? null : link.leadsTo,
      dayStartedAt,
      lastTriedAt: tried ? now : null,
      nextTryAt: nextTryOf(link.state, dayStartedAt, now),
      claimed: trying.claimed.has(link.normalizedUrl) ? 1 : 0,
      spellings: [link.normalizedUrl, link.leadsTo, ...spellingsOf(link.leadsTo)],
    };
  });
  const cell = <Value>(name: keyof (typeof rows)[number], column: string) =>
    sql<Value>`json_extract(link.value, ${`$.${name}`})`.as(column);
  const key = sql`json_extract(link.value, '$.normalizedUrl')`;
  const keys = links.flatMap(({ normalizedUrl, leadsTo }) => [normalizedUrl, leadsTo]);
  const isHeld = sql`exists (select 1 from json_each(link.value, '$.spellings') as spelling where spelling.value in (${heldSpellings(keys)}))`;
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
          claim: sql<string>`${mark}`.as("claim"),
          addedByToken: cell<number | null>("addedByToken", "added_by_token"),
          leadsTo: cell<string | null>("leadsTo", "leads_to"),
        })
        .from(sql`json_each(${JSON.stringify(rows)}) as link`)
        .where(
          and(
            not(isHeld),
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
        claim: sql`excluded.claim`,
        addedByToken: sql`excluded.added_by_token`,
        leadsTo: sql`coalesce(excluded.leads_to, ${waitingLinks.leadsTo})`,
      },
      setWhere: eq(waitingLinks.claim, trying.claim),
    })
    .returning({ normalizedUrl: waitingLinks.normalizedUrl });
}

const PLACE = sql<number>`rowid`;

export function waitingRead(db: Database, before: number | null) {
  return db
    .select({
      place: PLACE,
      url: waitingLinks.typedUrl,
      state: waitingLinks.state,
      lastTriedAt: waitingLinks.lastTriedAt,
      nextTryAt: waitingLinks.nextTryAt,
      claim: waitingLinks.claim,
    })
    .from(waitingLinks)
    .where(before === null ? undefined : lt(PLACE, before))
    .orderBy(desc(PLACE))
    .limit(PAGE_SIZE + 1);
}

type WaitingRow = Awaited<ReturnType<typeof waitingRead>>[number];

export function waitingPageOf(rows: ReadonlyArray<WaitingRow>): WaitingPage {
  const { items, next } = pageTail(rows, PAGE_SIZE, ({ place }) => String(place));

  return {
    links: items.map(({ url, state, lastTriedAt, nextTryAt, claim }) => ({
      url,
      state,
      lastTriedAt,
      nextTryAt,
      claim,
    })),
    next,
  };
}

export async function waitingPageAfter(db: Database, cursor: number): Promise<WaitingPage> {
  return waitingPageOf(await waitingRead(db, cursor));
}

export function waitingTotalRead(db: Database) {
  return db
    .select({ total: count(), triedAgain: count(waitingLinks.nextTryAt) })
    .from(waitingLinks);
}

export function waitingStateRead(db: Database, address: string) {
  return db
    .select({ state: waitingLinks.state })
    .from(waitingLinks)
    .where(waitsFor([address]));
}

export async function removeWaitingLink(
  db: Database,
  { url, claim }: Readonly<Pick<WaitingLink, "url" | "claim">>,
  shown: ShownLibrary,
): Promise<LibraryChanged | "changed" | "removed"> {
  const removed = await heldBatch(
    db,
    [
      db
        .delete(waitingLinks)
        .where(and(waitsFor([url]), sql`${waitingLinks.claim} is ${claim}`))
        .returning({ normalizedUrl: waitingLinks.normalizedUrl }),
      waitingStateRead(db, url),
    ] as const,
    showsLibrary(shown),
  );

  if (removed === null) return LIBRARY_CHANGED;

  const [gone, standing] = removed;

  return gone.length === 0 && standing.length > 0 ? "changed" : "removed";
}

export async function dueTries(db: Database, withRoom: SQLWrapper, limit: number) {
  const now = Date.now();
  const claim = crypto.randomUUID();
  const { addedByToken, dayStartedAt, nextTryAt, normalizedUrl, state } = waitingLinks;
  const dayIsOver = and(eq(state, "unreached"), lt(dayStartedAt, now - TRIES_END_MS));
  const token = db
    .select({ id: agentTokens.id })
    .from(agentTokens)
    .where(eq(agentTokens.id, addedByToken));
  const due = db
    .select({ normalizedUrl })
    .from(waitingLinks)
    .where(and(lte(nextTryAt, now), or(isNull(addedByToken), inArray(addedByToken, withRoom))))
    .orderBy(asc(nextTryAt))
    .limit(limit);
  const [, links] = await db.batch([
    db
      .update(waitingLinks)
      .set({ nextTryAt: null })
      .where(
        and(
          lte(nextTryAt, now),
          or(and(isNotNull(addedByToken), notExists(token)), dayIsOver),
          holdsNoRestore(db),
        ),
      ),
    db
      .update(waitingLinks)
      .set({ claim, nextTryAt: now + TRY_LEASE_MS })
      .where(and(inArray(normalizedUrl, due), holdsNoRestore(db)))
      .returning(),
  ]);

  return { links, trying: { claim, ...claimedKeys(links), library: null } satisfies LinkClaim };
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
