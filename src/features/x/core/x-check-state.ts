import { and, eq, gt, sql } from "drizzle-orm";
import type { SQLWrapper } from "drizzle-orm";

import { DAY_MS, MINUTE_MS } from "../../../core/contract/time-units.ts";
import type { XCheckFailure } from "../../../core/contract/x-api-contract.ts";
import { complianceJobName } from "../../../core/contract/x-compliance-contract.ts";
import { endedRuns, notedRun, runsNamed } from "../../../core/jobs/scheduled-run.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { evenIfOvertaken, guardedBatch, guardedWrite } from "../../../core/kernel/guards.ts";
import { longAgo, inArray } from "../../../core/kernel/sql-expressions.ts";
import { scheduledRuns, xChecks } from "../../../core/schema/schema.ts";
import { holdsOpenLibrary, openLibrary } from "./x-check-lease.ts";
import type { CheckLease } from "./x-check-lease.ts";

export type CheckRow = typeof xChecks.$inferSelect;

type Trigger = CheckRow["trigger"];

export const TAKEOVER_BUDGET_MS = 45_000;

export const X_REMOVED = "x-removed/";

export function removedPostsOf(task: string): number {
  return Number(task.split("/").at(-1));
}

const X_NEXT = "x-check-next/";

export function nextRead(db: Database) {
  return db.select({ task: scheduledRuns.task }).from(scheduledRuns).where(runsNamed(X_NEXT));
}

export function nextOf(
  notes: Awaited<ReturnType<typeof nextRead>>,
  row: Readonly<Pick<CheckRow, "jobId">> | undefined,
): string | null {
  const [note] = notes;
  const [jobId, next] = note?.task.slice(X_NEXT.length).split("/") ?? [];

  return next !== undefined && jobId === row?.jobId ? next : null;
}

const REMOVED_KEPT_MS = 90 * DAY_MS;

export const CLAIM_STALE_MS = 10 * MINUTE_MS;

const ROW_ID: Readonly<Record<Trigger, number>> = { schedule: 1, manual: 2 };

const LIVE = ["claimed", "running"] as const;

export type Fence = Readonly<Pick<CheckRow, "trigger" | "run">>;

export interface Holding {
  readonly fence: Readonly<Fence>;
  readonly lease: Readonly<CheckLease>;
}

export interface Claim
  extends
    Fence,
    Readonly<
      Pick<
        CheckRow,
        "jobName" | "ids" | "slice" | "bound" | "cursor" | "reservedMicros" | "reservedDay"
      >
    > {
  readonly now: number;
}

export function jobNameOf(previous: Readonly<CheckRow> | undefined): string {
  return previous?.jobName ?? complianceJobName(crypto.randomUUID());
}

export function checkRead(db: Database, trigger: Trigger) {
  return db.select().from(xChecks).where(eq(xChecks.id, ROW_ID[trigger]));
}

export function checkPending() {
  return sql`exists (select 1 from ${xChecks} where ${inArray(xChecks.state, LIVE)} or ${xChecks.reservedMicros} > 0)`;
}

export function checkRow(db: Database, trigger: Trigger): Promise<CheckRow | undefined> {
  return checkRead(db, trigger).then(([row]) => row);
}

export function fenceOf(row: Fence): Fence {
  return { trigger: row.trigger, run: row.run };
}

function fenced({ trigger, run }: Readonly<Fence>) {
  return and(eq(xChecks.id, ROW_ID[trigger]), eq(xChecks.run, run));
}

interface ManualOwner {
  readonly library: string;
  readonly previousRun: string | null;
  readonly failure: "not-configured" | "secret-missing" | null;
  readonly task?: never;
}

type Admission =
  | readonly [claim: Claim & { readonly trigger: "manual" }, owner: ManualOwner]
  | readonly [claim: Claim & { readonly trigger: "schedule" }, owner: CheckLease];

export async function claimedRun(
  db: Database,
  ...[claim, owner]: Admission
): Promise<"claimed" | "busy" | "refused"> {
  const reason = owner.task === undefined ? owner.failure : null;
  const values = {
    trigger: claim.trigger,
    run: claim.run,
    state: claim.trigger === "schedule" ? "claimed" : reason === null ? "running" : "failed",
    jobId: null,
    startedAt: claim.now,
    touchedAt: claim.now,
    endedAt: reason === null ? null : claim.now,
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
    reason,
  } as const;
  const claiming = db
    .insert(xChecks)
    .values({ id: ROW_ID[claim.trigger], jobName: claim.jobName, ...values })
    .onConflictDoUpdate({
      target: xChecks.id,
      set: values,
      setWhere:
        owner.task === undefined
          ? sql`${xChecks.run} = ${owner.previousRun} and ${xChecks.state} in ('done', 'failed')`
          : sql`${xChecks.state} in ('done', 'failed') or (${xChecks.state} = 'claimed' and ${longAgo(xChecks.touchedAt, CLAIM_STALE_MS, claim.now)})`,
    })
    .returning({ id: xChecks.id });
  const guard =
    owner.task === undefined ? openLibrary(db, owner.library) : holdsOpenLibrary(db, owner);
  const written = await guardedWrite(db, guard, claiming, []);

  if (written === null) return "refused";
  return written.length === 0 ? "busy" : "claimed";
}

export interface Reservation {
  readonly micros: number;
  readonly day: string;
}

interface Recorded {
  readonly now: number;
  readonly jobId?: string;
  readonly balanceMicros?: number | undefined;
  readonly attempts?: number | undefined;
}

function live(fence: Readonly<Fence>) {
  return and(fenced(fence), inArray(xChecks.state, LIVE));
}

export function runLive(fence: Readonly<Fence>) {
  return sql`exists (select 1 from ${xChecks} where ${live(fence)})`;
}

export function reservationRecorded(
  db: Database,
  fence: Readonly<Fence>,
  { micros, day }: Readonly<Reservation>,
  now: number,
) {
  return db
    .update(xChecks)
    .set({ touchedAt: now, reservedMicros: micros, reservedDay: day })
    .where(live(fence));
}

export function reservationHeld(row: Fence) {
  return sql`exists (select 1 from ${xChecks} where ${and(fenced(row), gt(xChecks.reservedMicros, 0), inArray(xChecks.state, ["done", "failed"]))})`;
}

export function reservationTaken(db: Database, row: Fence) {
  return db.update(xChecks).set({ reservedMicros: 0 }).where(fenced(row));
}

export async function recordedRun(
  db: Database,
  fence: Readonly<Fence>,
  { now, jobId, balanceMicros, attempts }: Readonly<Recorded>,
  lease: Readonly<CheckLease>,
): Promise<boolean> {
  const guard = holdsOpenLibrary(db, lease);
  const written = await db
    .update(xChecks)
    .set({
      touchedAt: now,
      state: jobId === undefined ? sql`${xChecks.state}` : "running",
      jobId: jobId ?? sql`${xChecks.jobId}`,
      balanceMicros: balanceMicros ?? sql`${xChecks.balanceMicros}`,
      attempts: attempts ?? sql`${xChecks.attempts}`,
    })
    .where(and(live(fence), guard))
    .returning({ id: xChecks.id });

  return written.length > 0;
}

export function notedNext(
  db: Database,
  { fence, lease }: Readonly<Holding>,
  jobId: string,
  next: string | null,
  now: number,
): Promise<boolean> {
  return guardedBatch(db, sql`${holdsOpenLibrary(db, lease)} and ${runLive(fence)}`, [
    endedRuns(db, runsNamed(X_NEXT)),
    ...(next === null ? [] : [notedRun(db, `${X_NEXT}${jobId}/${next}`, now)]),
  ]);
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
    .where(and(fenced(fence), eq(xChecks.state, "running"), holdsOpenLibrary(db, lease)))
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
    .where(and(fenced(fence), eq(xChecks.state, "running"), holdsOpenLibrary(db, lease)))
    .returning({ id: xChecks.id });

  return written.length > 0;
}

type Counts = Readonly<{ looked: number }>;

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
  | {
      readonly kind: "failed";
      readonly reason: XCheckFailure;
      readonly counts?: Counts;
      readonly jobMayRun?: boolean;
    };

export async function endedRun(
  db: Database,
  fence: Readonly<Fence>,
  now: number,
  outcome: Readonly<Outcome>,
  lease: Readonly<CheckLease>,
): Promise<CheckRow | null> {
  const keepsReservation = outcome.kind === "failed" && outcome.jobMayRun === true;
  const ending = db
    .update(xChecks)
    .set({
      state: outcome.kind,
      endedAt: now,
      touchedAt: now,
      reason: outcome.kind === "failed" ? outcome.reason : null,
      reservedMicros: keepsReservation ? 0 : sql`${xChecks.reservedMicros}`,
      looked: outcome.counts?.looked ?? sql`${xChecks.looked}`,
      cursor: outcome.kind === "done" ? null : sql`${xChecks.cursor}`,
      downloadedAt: outcome.kind === "done" ? null : sql`${xChecks.downloadedAt}`,
    })
    .where(and(live(fence), holdsOpenLibrary(db, lease)))
    .returning();
  const removed = and(
    fenced(fence),
    eq(xChecks.trigger, "schedule"),
    eq(xChecks.endedAt, now),
    gt(xChecks.removed, 0),
  );
  const count = sql`(select ${xChecks.removed} from ${xChecks} where ${removed})`;
  const [[ended]] = await db.batch([
    ending,
    evenIfOvertaken(
      notedRun(
        db,
        sql`${`${X_REMOVED}${fence.run}/`} || ${count}`,
        now,
        sql`changes() > 0 and exists ${count}`,
      ),
    ),
    evenIfOvertaken(
      endedRuns(
        db,
        sql`${runsNamed(X_REMOVED)} and ${scheduledRuns.lastRunAt} < ${now - REMOVED_KEPT_MS}`,
      ),
    ),
  ] as const);

  return ended ?? null;
}

export function balanceForgotten(db: Database) {
  return db.update(xChecks).set({ balanceMicros: null }).where(eq(xChecks.id, ROW_ID.schedule));
}

export function balanceLearned(db: Database, micros: number, when: Readonly<SQLWrapper>) {
  const held = xChecks.balanceMicros;

  return db
    .update(xChecks)
    .set({
      balanceMicros: sql`case when ${xChecks.reservedMicros} = 0 then ${micros} when ${held} < ${micros} then null else ${held} end`,
    })
    .where(and(eq(xChecks.id, ROW_ID.schedule), sql`${when}`));
}

export function resetCheckProgress(db: Database, when: SQLWrapper = sql`true`) {
  return db.delete(xChecks).where(sql`${when}`);
}
