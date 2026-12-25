import { and, eq, sql } from "drizzle-orm";
import type { SQL, SQLWrapper } from "drizzle-orm";

import type { XReadNote } from "../../../core/contract/x-read-note.ts";
import { suppliedDropped } from "../../../core/digest-state/supplied-digest.ts";
import { closeMatchingJobs } from "../../../core/jobs/job-close.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { items, jobs } from "../../../core/schema/schema.ts";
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

export function clearedForRefetch(db: Database, where: SQL) {
  return [suppliedDropped(db, where), reopenedFetch(db, where)] as const;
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
    ...closeMatchingJobs(db, and(eq(jobs.itemId, itemId), eq(jobs.kind, "digest"), held) ?? sql`0`),
  ];
}
