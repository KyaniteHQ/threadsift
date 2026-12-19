import { and, eq, inArray, sql } from "drizzle-orm";
import type { SQLWrapper } from "drizzle-orm";

import { MINUTE_MS } from "../../../core/contract/time-units.ts";
import {
  X_API_BATCH_ID_MICROS,
  X_API_POST_MICROS,
  X_API_USAGE_READ_MICROS,
} from "../../../core/contract/x-api-contract.ts";
import type {
  XCheckFailure,
  XCheckRunView,
  XCheckSlice,
  XCheckView,
} from "../../../core/contract/x-api-contract.ts";
import { complianceJobName } from "../../../core/contract/x-compliance-contract.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { guardedWrite } from "../../../core/kernel/guards.ts";
import { xChecks } from "../../../core/kernel/schema.ts";
import { utcDayOf } from "./x-api-spend.ts";
import { storedPostCount } from "./x-check-ids.ts";
import { holdsCheckLease } from "./x-check-lease.ts";
import type { CheckLease } from "./x-check-lease.ts";
import { checkSpentOn } from "./x-check-spend.ts";

export type CheckRow = typeof xChecks.$inferSelect;

export type Trigger = CheckRow["trigger"];

export const CLAIM_STALE_MS = 10 * MINUTE_MS;

const ROW_ID: Readonly<Record<Trigger, number>> = { schedule: 1, manual: 2 };

const LIVE = ["claimed", "running"] as const;

export interface Fence {
  readonly trigger: Trigger;
  readonly run: string;
}

export interface Holding {
  readonly fence: Readonly<Fence>;
  readonly lease: Readonly<CheckLease>;
}

export interface Claim extends Fence {
  readonly jobName: string | null;
  readonly now: number;
  readonly ids: number;
  readonly slice: XCheckSlice;
  readonly bound: string | null;
  readonly cursor: string | null;
  readonly reservedMicros: number;
  readonly reservedDay: string | null;
}

export function jobNameOf(previous: Readonly<CheckRow> | undefined): string {
  return previous?.jobName ?? complianceJobName(crypto.randomUUID());
}

export function checkRow(db: Database, trigger: Trigger): Promise<CheckRow | undefined> {
  return db
    .select()
    .from(xChecks)
    .where(eq(xChecks.id, ROW_ID[trigger]))
    .then(([row]) => row);
}

export function fenceOf(row: Readonly<Pick<CheckRow, "trigger" | "run">>): Fence {
  return { trigger: row.trigger, run: row.run };
}

function fenced({ trigger, run }: Readonly<Fence>) {
  return and(eq(xChecks.id, ROW_ID[trigger]), eq(xChecks.run, run));
}

function ownedBy(lease: Readonly<CheckLease> | null) {
  return lease === null ? undefined : holdsCheckLease(lease);
}

export async function claimedRun(
  db: Database,
  claim: Readonly<Claim>,
  lease: Readonly<CheckLease> | null,
): Promise<boolean> {
  const values = {
    trigger: claim.trigger,
    run: claim.run,
    state: claim.trigger === "manual" ? "running" : "claimed",
    jobId: null,
    startedAt: claim.now,
    touchedAt: claim.now,
    endedAt: null,
    slice: claim.slice,
    bound: claim.bound,
    ids: claim.ids,
    looked: 0,
    removed: 0,
    refreshed: 0,
    cursor: claim.cursor,
    downloadedAt: null,
    attempts: 0,
    reservedMicros: claim.reservedMicros,
    reservedDay: claim.reservedDay,
    balanceMicros: null,
    reason: null,
  } as const;
  const claiming = db
    .insert(xChecks)
    .values({ id: ROW_ID[claim.trigger], jobName: claim.jobName, ...values })
    .onConflictDoUpdate({
      target: xChecks.id,
      set: values,
      setWhere: sql`${xChecks.state} in ('done', 'failed') or (${xChecks.state} = 'claimed' and ${xChecks.touchedAt} < ${claim.now - CLAIM_STALE_MS})`,
    })
    .returning({ id: xChecks.id });
  const written =
    lease === null ? await claiming : await guardedWrite(db, holdsCheckLease(lease), claiming, []);

  return written !== null && written.length > 0;
}

interface Recorded {
  readonly now: number;
  readonly jobId?: string;
  readonly balanceMicros?: number | undefined;
  readonly attempts?: number | undefined;
  readonly reservation?: Readonly<{ micros: number; day: string }>;
}

export async function recordedRun(
  db: Database,
  fence: Readonly<Fence>,
  { now, jobId, balanceMicros, attempts, reservation }: Readonly<Recorded>,
  lease: Readonly<CheckLease>,
): Promise<boolean> {
  const written = await db
    .update(xChecks)
    .set({
      touchedAt: now,
      state: jobId === undefined ? sql`${xChecks.state}` : "running",
      jobId: jobId ?? sql`${xChecks.jobId}`,
      balanceMicros: balanceMicros ?? sql`${xChecks.balanceMicros}`,
      attempts: attempts ?? sql`${xChecks.attempts}`,
      reservedMicros: reservation?.micros ?? sql`${xChecks.reservedMicros}`,
      reservedDay: reservation?.day ?? sql`${xChecks.reservedDay}`,
    })
    .where(and(fenced(fence), inArray(xChecks.state, LIVE), holdsCheckLease(lease)))
    .returning({ id: xChecks.id });

  return written.length > 0;
}

export async function stampedDownload(
  db: Database,
  fence: Readonly<Fence>,
  now: number,
  lease: Readonly<CheckLease>,
): Promise<number | null> {
  const [written] = await db
    .update(xChecks)
    .set({ downloadedAt: sql`coalesce(${xChecks.downloadedAt}, ${now})` })
    .where(and(fenced(fence), eq(xChecks.state, "running"), holdsCheckLease(lease)))
    .returning({ downloadedAt: xChecks.downloadedAt });

  return written?.downloadedAt ?? null;
}

interface Progress {
  readonly now: number;
  readonly looked: number;
  readonly cursor: string | null;
}

export async function progressedRun(
  db: Database,
  fence: Readonly<Fence>,
  progress: Readonly<Progress>,
  lease: Readonly<CheckLease>,
): Promise<boolean> {
  const written = await db
    .update(xChecks)
    .set({
      touchedAt: progress.now,
      looked: sql`${xChecks.looked} + ${progress.looked}`,
      cursor: progress.cursor,
    })
    .where(and(fenced(fence), eq(xChecks.state, "running"), ownedBy(lease)))
    .returning({ id: xChecks.id });

  return written.length > 0;
}

export type Counts = Readonly<{ looked: number }>;

export interface Counted {
  readonly removed: SQLWrapper | number;
  readonly refreshed: SQLWrapper | number;
}

export function countedRun(db: Database, fence: Readonly<Fence>, counted: Readonly<Counted>) {
  return db
    .update(xChecks)
    .set({
      removed: sql`${xChecks.removed} + ${counted.removed}`,
      refreshed: sql`${xChecks.refreshed} + ${counted.refreshed}`,
    })
    .where(and(fenced(fence), eq(xChecks.state, "running")));
}

export type Outcome =
  | { readonly kind: "done"; readonly counts?: Counts }
  | { readonly kind: "failed"; readonly reason: XCheckFailure; readonly counts?: Counts };

export async function endedRun(
  db: Database,
  fence: Readonly<Fence>,
  now: number,
  outcome: Readonly<Outcome>,
  lease: Readonly<CheckLease> | null,
): Promise<CheckRow | null> {
  const [ended] = await db
    .update(xChecks)
    .set({
      state: outcome.kind,
      endedAt: now,
      touchedAt: now,
      reason: outcome.kind === "failed" ? outcome.reason : null,
      looked: outcome.counts?.looked ?? sql`${xChecks.looked}`,
      cursor: outcome.kind === "done" ? null : sql`${xChecks.cursor}`,
      downloadedAt: outcome.kind === "done" ? null : sql`${xChecks.downloadedAt}`,
    })
    .where(and(fenced(fence), inArray(xChecks.state, LIVE), ownedBy(lease)))
    .returning();

  return ended ?? null;
}

export async function failedRun(
  db: Database,
  claim: Readonly<Claim>,
  reason: XCheckFailure,
): Promise<void> {
  if (!(await claimedRun(db, claim, null))) return;

  await endedRun(db, claim, claim.now, { kind: "failed", reason }, null);
}

const NEVER: XCheckRunView = {
  state: "never",
  startedAt: null,
  endedAt: null,
  slice: "all",
  ids: 0,
  looked: 0,
  removed: 0,
  refreshed: 0,
  reason: null,
};

function runViewOf(row: Readonly<CheckRow> | undefined): XCheckRunView {
  if (row === undefined) return NEVER;

  return {
    state: row.state === "claimed" ? "running" : row.state,
    startedAt: row.startedAt,
    endedAt: row.endedAt,
    slice: row.slice,
    ids: row.ids,
    looked: row.looked,
    removed: row.removed,
    refreshed: row.refreshed,
    reason: row.reason,
  };
}

export function batchNeedMicros(posts: number): number {
  return posts * X_API_BATCH_ID_MICROS + 2 * X_API_USAGE_READ_MICROS;
}

export async function checkView(db: Database, now: number): Promise<XCheckView> {
  const [scheduled, manual, storedPosts, spentTodayMicros] = await Promise.all([
    checkRow(db, "schedule"),
    checkRow(db, "manual"),
    storedPostCount(db),
    checkSpentOn(db, utcDayOf(now)),
  ]);

  return {
    scheduled: runViewOf(scheduled),
    manual: runViewOf(manual),
    storedPosts,
    needMicros: storedPosts * X_API_POST_MICROS,
    batchNeedMicros: batchNeedMicros(storedPosts),
    spentTodayMicros,
  };
}
