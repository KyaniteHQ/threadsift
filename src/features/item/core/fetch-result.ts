import { and, eq, not, sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";

import { GIVEN_UP_READS } from "../../../core/contract/fetch-results.ts";
import type { GivenUpRead } from "../../../core/contract/fetch-results.ts";
import type { XPostGoneNote, XReadNote } from "../../../core/contract/x-read-note.ts";
import { sentDigestDue } from "../../../core/digest-state/digest-opening.ts";
import { wokenCallerDigests } from "../../../core/digest-state/digest-waiting.ts";
import { holdsSupplied, suppliedDropped } from "../../../core/digest-state/supplied-digest.ts";
import { closeMatchingJobs } from "../../../core/jobs/job-close.ts";
import type { JobWrites } from "../../../core/jobs/job-outcome.ts";
import { openingItemJob } from "../../../core/jobs/job-rows.ts";
import type { OpenedJobs } from "../../../core/jobs/job-rows.ts";
import { wokenBotWaits } from "../../../core/jobs/job-waiting.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { inArray, onlyWhen } from "../../../core/kernel/sql-expressions.ts";
import type { Change } from "../../../core/library-hold/change.ts";
import { items } from "../../../core/schema/schema.ts";
import { holdsCapturedPage } from "./captured-page.ts";
import { HOLDS_CONTENT, HOLDS_POST } from "./holds-content.ts";
import { reopenedFetch } from "./settle.ts";

const PAGE_WAITS = holdsCapturedPage(items.id);

const KEEPS_CONTENT = sql`(${HOLDS_CONTENT} and not ${PAGE_WAITS})`;

function sentDigestsUsed(db: Database, scope: SQL) {
  return sentDigestDue(db, sql`${scope} and not ${PAGE_WAITS}`);
}

export function sentDigestUsed(db: Database, itemId: number): JobWrites {
  const now = Date.now();

  return [
    sentDigestsUsed(db, eq(items.id, itemId)),
    wokenBotWaits(db, {
      moved: { kind: "item-content", itemId },
      now,
      when: holdsSupplied(sql`${itemId}`),
    }),
    wokenCallerDigests(db, { itemId, now }),
  ];
}

export function unreadPageDigestDropped(db: Database, itemId: number) {
  return suppliedDropped(db, sql`${items.id} = ${itemId} and ${PAGE_WAITS} and ${HOLDS_CONTENT}`);
}

function unreadFetch(
  db: Database,
  itemId: number,
  fetch: "status" | "unreadable",
  xNote: XReadNote | null,
) {
  return db.update(items).set({ fetch, xNote, reason: null }).where(eq(items.id, itemId));
}

export function unconfirmedFetch(db: Database, itemId: number, xNote: XReadNote | null): JobWrites {
  return [unreadFetch(db, itemId, "unreadable", xNote), ...sentDigestUsed(db, itemId)];
}

export function unavailableFetch(db: Database, itemId: number): JobWrites {
  return [
    unreadFetch(db, itemId, "status", "bot-unavailable"),
    suppliedDropped(db, and(eq(items.id, itemId), not(HOLDS_POST)) ?? sql`0`),
    ...sentDigestUsed(db, itemId),
  ];
}

export function goneFetch(db: Database, itemId: number, note: XPostGoneNote): JobWrites {
  return [unreadFetch(db, itemId, "status", note), suppliedDropped(db, eq(items.id, itemId))];
}

export function itemFetchedAgain(
  db: Database,
  itemId: number,
  { address, now, onlyIf }: Readonly<{ address: string; now: number; onlyIf: SQL }>,
): Change<OpenedJobs> {
  const where = onlyWhen(eq(items.id, itemId), onlyIf);
  const opening = openingItemJob(db, { kind: "fetch", address, now, where });

  return {
    before: [],
    writes: [suppliedDropped(db, where), reopenedFetch(db, where), opening],
    read: (resultOf) => resultOf(opening),
  };
}

function failedFetch(
  db: Database,
  itemId: number,
  reason: GivenUpRead,
  xNote: XReadNote | SQL<XReadNote | null> | null,
): JobWrites {
  return [
    db
      .update(items)
      .set({
        reason: sql<typeof reason | null>`case when ${KEEPS_CONTENT} then null else ${reason} end`,
        fetch: sql<
          typeof reason
        >`case when ${KEEPS_CONTENT} then ${reason} else ${items.fetch} end`,
        xNote,
      })
      .where(eq(items.id, itemId)),
    ...sentDigestUsed(db, itemId),
  ];
}

export function rateLimitedFetch(db: Database, itemId: number): JobWrites {
  return failedFetch(db, itemId, "rate-limited", null);
}

export function gaveUpFetch(
  db: Database,
  itemId: number,
  xNote: XReadNote | SQL<XReadNote | null> | null,
): JobWrites {
  return [
    ...failedFetch(db, itemId, "gave-up", xNote),
    ...closeMatchingJobs(db, {
      kind: "digest",
      itemId,
      when: holdsCapturedPage(sql`${itemId}`),
    }),
  ];
}

export function restoredReads(db: Database): JobWrites {
  return [
    db
      .update(items)
      .set({ fetch: sql`${items.reason}`, reason: null })
      .where(and(inArray(items.reason, GIVEN_UP_READS), KEEPS_CONTENT)),
    sentDigestsUsed(db, sql`1`),
  ];
}
