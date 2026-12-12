import { isNotNull, sql } from "drizzle-orm";
import type { SQL, SQLWrapper } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";

import { utf8Length } from "../contract/encoding.ts";
import { HttpUrlSchema } from "../contract/item-wire.ts";
import { isRefusedLink, parseLink } from "../contract/links.ts";
import {
  PAGE_BYTES,
  PAGE_LINK_BYTES,
  SuppliedPageSchema,
  pageRefusal,
} from "../contract/supplied-page.ts";
import type { Database } from "./database.ts";
import { parsedJson } from "./parsed-json.ts";
import { items, jobs } from "./schema.ts";

const FETCH = "fetch";

const openFetches = alias(jobs, "open_fetches");

export function isStoredPage(stored: string): boolean {
  return utf8Length(stored) <= PAGE_BYTES && parsedJson(SuppliedPageSchema, stored) !== null;
}

export function takesPage(address: string): boolean {
  return (
    utf8Length(address) <= PAGE_LINK_BYTES &&
    HttpUrlSchema.safeParse(address).success &&
    !isRefusedLink(address) &&
    pageRefusal(address) === null
  );
}

export function capturesItem(address: string, key: string, original: string): boolean {
  if (
    !takesPage(address) ||
    !HttpUrlSchema.safeParse(key).success ||
    utf8Length(key) > PAGE_LINK_BYTES ||
    utf8Length(original) > PAGE_LINK_BYTES
  ) {
    return false;
  }

  const identity = parseLink(address).normalizedUrl;

  return identity === key || identity === parseLink(key).normalizedUrl;
}

function capturedColumn(
  itemId: Readonly<SQLWrapper>,
  column: typeof jobs.page | typeof jobs.address,
) {
  return sql`(select ${column} from ${jobs} where ${jobs.itemId} = ${itemId} and ${jobs.kind} = ${FETCH} and ${isNotNull(jobs.page)} order by ${jobs.id} desc limit 1)`;
}

export function capturedPageOf(itemId: Readonly<SQLWrapper>): SQL {
  return capturedColumn(itemId, jobs.page);
}

export function capturedAddressOf(itemId: Readonly<SQLWrapper>): SQL {
  return capturedColumn(itemId, jobs.address);
}

export function parkFetch(
  db: Database,
  { itemId, address, page }: Readonly<{ itemId: number; address: string; page: string }>,
) {
  return db.insert(jobs).values({
    kind: FETCH,
    itemId,
    address,
    state: "done",
    nextAttemptAt: 0,
    page,
  });
}

export function parkFetches(
  db: Database,
  {
    from,
    id,
    key,
    address,
    page,
  }: Readonly<{ from: SQL; id: SQL; key: SQL; address: SQL; page: SQL }>,
) {
  return db.insert(jobs).select(
    db
      .select({
        id: sql<null>`null`.as("id"),
        kind: sql<typeof FETCH>`${FETCH}`.as("kind"),
        itemId: sql<number>`${id}`.as("item_id"),
        address: sql<string>`${address}`.as("address"),
        state: sql<"done">`'done'`.as("state"),
        attempts: sql<number>`0`.as("attempts"),
        staleRequeues: sql<number>`0`.as("stale_requeues"),
        attemptGeneration: sql<null>`null`.as("attempt_generation"),
        attemptPending: sql<null>`null`.as("attempt_pending"),
        nextAttemptAt: sql<number>`0`.as("next_attempt_at"),
        claimExpires: sql<null>`null`.as("claim_expires"),
        waitReason: sql<null>`null`.as("wait_reason"),
        page: sql<string>`${page}`.as("page"),
        topicId: sql<null>`null`.as("topic_id"),
      })
      .from(from)
      .where(
        sql`exists (select 1 from ${items} where ${items.id} = ${id} and ${items.normalizedUrl} = ${key})`,
      ),
  );
}

export function parkedOf(
  normalizedUrl: string,
  column: typeof jobs.page | typeof jobs.address,
): SQL<string | null> {
  return sql<
    string | null
  >`(select ${column} from ${jobs} where ${jobs.kind} = ${FETCH} and ${jobs.state} = 'done' and ${isNotNull(jobs.page)} and ${jobs.itemId} = (select ${items.id} from ${items} where ${items.normalizedUrl} = ${normalizedUrl}) order by ${jobs.id} desc limit 1)`;
}

export function handedOn(db: Database, normalizedUrl: string) {
  return db
    .update(jobs)
    .set({ page: null })
    .where(
      sql`${jobs.itemId} = (select ${items.id} from ${items} where ${items.normalizedUrl} = ${normalizedUrl}) and ${jobs.kind} = ${FETCH} and ${jobs.state} = 'done' and ${isNotNull(jobs.page)} and exists (select 1 from ${jobs} as open_fetches where ${openFetches.itemId} = ${jobs.itemId} and ${openFetches.kind} = ${FETCH} and ${openFetches.state} <> 'done' and ${openFetches.page} = ${jobs.page})`,
    );
}
