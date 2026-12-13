import { and, eq, inArray, sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";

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
import { xChecks } from "../../../core/kernel/schema.ts";
import { utcDayOf } from "./x-api-spend.ts";
import { storedPostCount } from "./x-check-ids.ts";
import { checkSpentOn } from "./x-check-spend.ts";
import type { Ledger } from "./x-reply-withdraw.ts";

export type CheckRow = typeof xChecks.$inferSelect;

export type Trigger = CheckRow["trigger"];

export const CLAIM_STALE_MS = 10 * MINUTE_MS;

const ROW_ID: Readonly<Record<Trigger, number>> = { schedule: 1, manual: 2 };

const LIVE = ["claimed", "running"] as const;

export interface Fence {
  readonly trigger: Trigger;
  readonly run: string;
  readonly stamp: number;
}

export interface Claim extends Fence {
  readonly jobName: string | null;
  readonly now: number;
  readonly ids: number;
  readonly slice: XCheckSlice;
  readonly bound: string | null;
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

function fenced({ trigger, run, stamp }: Readonly<Fence>): SQL {
  return sql`${xChecks.id} = ${ROW_ID[trigger]} and ${xChecks.run} = ${run} and ${xChecks.touchedAt} = ${stamp}`;
}

function owned(fence: Readonly<Fence>): SQL {
  return sql`${fenced(fence)} and ${xChecks.state} = 'running'`;
}

export function owns(fence: Readonly<Fence>): SQL {
  return sql`exists (select 1 from ${xChecks} where ${owned(fence)})`;
}

export interface Owned {
  readonly fence: Fence;
  readonly row: CheckRow;
}

export async function ownedRun(
  db: Database,
  row: Readonly<Pick<CheckRow, "trigger" | "run" | "touchedAt">>,
  now: number,
): Promise<Owned | null> {
  const fence = { trigger: row.trigger, run: row.run, stamp: Math.max(now, row.touchedAt + 1) };
  const [current] = await db
    .update(xChecks)
    .set({ touchedAt: fence.stamp })
    .where(owned({ ...fence, stamp: row.touchedAt }))
    .returning();

  return current === undefined ? null : { fence, row: current };
}

export function renewedRun(db: Database, fence: Readonly<Fence>, now: number) {
  return ownedRun(db, { trigger: fence.trigger, run: fence.run, touchedAt: fence.stamp }, now);
}

export async function claimedRun(
  db: Database,
  claim: Readonly<Claim>,
  writes: ReadonlyArray<BatchItem<"sqlite">> = [],
): Promise<boolean> {
  const values = {
    trigger: claim.trigger,
    run: claim.run,
    state: claim.trigger === "manual" ? "running" : "claimed",
    jobId: null,
    startedAt: claim.now,
    touchedAt: claim.stamp,
    endedAt: null,
    completedJob: null,
    slice: claim.slice,
    bound: claim.bound,
    ids: claim.ids,
    looked: 0,
    removed: 0,
    refreshed: 0,
    cursor: null,
    attempts: 0,
    reservedMicros: claim.reservedMicros,
    reservedDay: claim.reservedDay,
    balanceMicros: null,
    reason: null,
  } as const;
  const claimed = db
    .insert(xChecks)
    .values({ id: ROW_ID[claim.trigger], jobName: claim.jobName, ...values })
    .onConflictDoUpdate({
      target: xChecks.id,
      set: values,
      setWhere: sql`${xChecks.state} in ('done', 'failed') or (${xChecks.state} = 'claimed' and ${xChecks.touchedAt} < ${claim.now - CLAIM_STALE_MS})`,
    })
    .returning({ id: xChecks.id });
  const [written] = await db.batch([claimed, ...writes]);

  return written.length > 0;
}

interface Recorded {
  readonly jobId?: string;
  readonly completedJob?: string;
  readonly balanceMicros?: number | undefined;
  readonly attempts?: number | undefined;
  readonly reservation?: Readonly<{ micros: number; day: string }>;
}

export async function recordedRun(
  db: Database,
  fence: Readonly<Fence>,
  { jobId, completedJob, balanceMicros, attempts, reservation }: Readonly<Recorded>,
): Promise<boolean> {
  const written = await db
    .update(xChecks)
    .set({
      state: jobId === undefined ? sql`${xChecks.state}` : "running",
      jobId: jobId ?? sql`${xChecks.jobId}`,
      completedJob: completedJob ?? sql`${xChecks.completedJob}`,
      balanceMicros: balanceMicros ?? sql`${xChecks.balanceMicros}`,
      attempts: attempts ?? sql`${xChecks.attempts}`,
      reservedMicros: reservation?.micros ?? sql`${xChecks.reservedMicros}`,
      reservedDay: reservation?.day ?? sql`${xChecks.reservedDay}`,
    })
    .where(and(fenced(fence), inArray(xChecks.state, LIVE)))
    .returning({ id: xChecks.id });

  return written.length > 0;
}

export interface Tally {
  readonly looked?: number;
  readonly removed?: number | SQL;
  readonly refreshed?: number | SQL;
  readonly cursor?: string | null | undefined;
}

export function tallied(db: Database, fence: Readonly<Fence>, tally: Readonly<Tally>) {
  return db
    .update(xChecks)
    .set({
      looked: sql`min(${xChecks.ids}, ${xChecks.looked} + ${tally.looked ?? 0})`,
      removed: sql`${xChecks.removed} + ${tally.removed ?? 0}`,
      refreshed: sql`${xChecks.refreshed} + ${tally.refreshed ?? 0}`,
      cursor: tally.cursor === undefined ? sql`${xChecks.cursor}` : tally.cursor,
    })
    .where(owned(fence));
}

export function ledgerOf(db: Database, fence: Readonly<Fence>): Ledger {
  return { owns: owns(fence), tallied: (tally) => tallied(db, fence, tally) };
}

export async function progressedRun(
  db: Database,
  fence: Readonly<Fence>,
  tally: Readonly<Tally>,
): Promise<boolean> {
  const written = await tallied(db, fence, tally).returning({ id: xChecks.id });

  return written.length > 0;
}

export type Outcome =
  | { readonly kind: "done" }
  | { readonly kind: "failed"; readonly reason: XCheckFailure };

export async function endedRun(
  db: Database,
  fence: Readonly<Fence>,
  now: number,
  outcome: Readonly<Outcome>,
): Promise<CheckRow | null> {
  const [ended] = await db
    .update(xChecks)
    .set({
      state: outcome.kind,
      endedAt: now,
      touchedAt: now,
      reason: outcome.kind === "failed" ? outcome.reason : null,
      cursor: outcome.kind === "done" ? null : sql`${xChecks.cursor}`,
    })
    .where(and(fenced(fence), inArray(xChecks.state, LIVE)))
    .returning();

  return ended ?? null;
}

export async function failedRun(
  db: Database,
  claim: Readonly<Claim>,
  reason: XCheckFailure,
): Promise<void> {
  if (await claimedRun(db, claim)) await endedRun(db, claim, claim.now, { kind: "failed", reason });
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
