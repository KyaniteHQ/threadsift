import { eq, sql } from "drizzle-orm";
import type { SQL, SQLWrapper } from "drizzle-orm";

import type { FreshAddress } from "../../../core/contract/stored-address.ts";
import type { XReadNote } from "../../../core/contract/x-read-note.ts";
import { suppliedDropped } from "../../../core/digest-state/supplied-digest.ts";
import { closeMatchingJobs } from "../../../core/jobs/job-close.ts";
import { openingItemJob } from "../../../core/jobs/job-rows.ts";
import type { OpenedJobs } from "../../../core/jobs/job-rows.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { onlyWhen } from "../../../core/kernel/sql-expressions.ts";
import type { Change } from "../../../core/library-hold/change.ts";
import { items } from "../../../core/schema/schema.ts";
import { holdsCapturedPage } from "./captured-page.ts";
import { reopenedFetch } from "./settle.ts";

export function withdrawnFetch(
  db: Database,
  itemId: number,
  fetch: "status" | "unreadable",
  xNote: XReadNote | null,
) {
  return [
    db.update(items).set({ fetch, xNote, reason: null }).where(eq(items.id, itemId)),
    suppliedDropped(db, eq(items.id, itemId)),
  ] as const;
}

export function itemFetchedAgain(
  db: Database,
  itemId: number,
  { address, now, onlyIf }: Readonly<{ address: FreshAddress; now: number; onlyIf: SQL }>,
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
  reason: "gave-up" | "rate-limited",
  xNote: XReadNote | SQL<XReadNote | null> | null,
  keepsSupplied: Readonly<SQLWrapper> = sql`0`,
) {
  return [
    db.update(items).set({ reason, xNote }).where(eq(items.id, itemId)),
    suppliedDropped(db, sql`${items.id} = ${itemId} and not (${keepsSupplied})`),
  ] as const;
}

export function rateLimitedFetch(db: Database, itemId: number) {
  return failedFetch(db, itemId, "rate-limited", null);
}

export function gaveUpFetch(
  db: Database,
  itemId: number,
  xNote: XReadNote | SQL<XReadNote | null> | null,
) {
  const held = holdsCapturedPage(sql`${itemId}`);

  return [
    ...failedFetch(db, itemId, "gave-up", xNote, held),
    ...closeMatchingJobs(db, { kind: "digest", itemIds: itemId, when: held }),
  ];
}
