import { and, eq, isNotNull, sql } from "drizzle-orm";
import type { SQL, SQLWrapper } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";

import {
  PAGE_BYTES,
  SuppliedPageSchema,
  pageBytes,
  pageRefusal,
} from "../contract/supplied-page.ts";
import type { Database } from "./database.ts";
import { jobIs, jobOpen } from "./job-tables.ts";
import { parsedJson } from "./parsed-json.ts";
import { items, jobs } from "./schema.ts";

const FETCH = "fetch";

const openFetches = alias(jobs, "open_fetches");

const parkedFetch = alias(jobs, "parked_fetch");

export function isStoredPage(stored: string): boolean {
  const page = parsedJson(SuppliedPageSchema, stored);

  return page !== null && pageBytes(page) <= PAGE_BYTES;
}

export function isPageFor(stored: string, address: string): boolean {
  return isStoredPage(stored) && pageRefusal(address) === null;
}

export function capturedPageOf(itemId: Readonly<SQLWrapper>): SQL {
  return sql`(select ${jobs.page} from ${jobs} where ${jobs.itemId} = ${itemId} and ${jobs.kind} = ${FETCH} and ${isNotNull(jobs.page)} order by ${jobs.id} desc limit 1)`;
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
  { from, id, address, page }: Readonly<{ from: SQL; id: SQL; address: SQL; page: SQL }>,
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
      .where(sql`exists (select 1 from ${items} where ${items.id} = ${id})`),
  );
}

export interface ParkedPage {
  readonly id: number;
  readonly page: string;
}

export async function parkedPageFor(
  db: Database,
  normalizedUrl: string,
  address: string,
): Promise<ParkedPage | null> {
  const [parked] = await db
    .select({ id: jobs.id, page: jobs.page })
    .from(jobs)
    .innerJoin(items, eq(items.id, jobs.itemId))
    .where(
      and(
        eq(items.normalizedUrl, normalizedUrl),
        eq(jobs.kind, FETCH),
        jobIs("done"),
        isNotNull(jobs.page),
      ),
    )
    .orderBy(sql`${jobs.id} desc`)
    .limit(1);

  const stored = parked?.page;

  return parked !== undefined &&
    stored !== null &&
    stored !== undefined &&
    isPageFor(stored, address)
    ? { id: parked.id, page: stored }
    : null;
}

export function handedOn(db: Database, { id, page }: Readonly<ParkedPage>) {
  return db
    .update(jobs)
    .set({ page: null })
    .where(
      and(
        eq(jobs.id, id),
        sql`exists (select 1 from ${jobs} as open_fetches where ${openFetches.itemId} = (select ${parkedFetch.itemId} from ${jobs} as parked_fetch where ${parkedFetch.id} = ${id}) and ${openFetches.kind} = ${FETCH} and ${jobOpen(openFetches.state)} and ${openFetches.page} = ${page})`,
      ),
    );
}
