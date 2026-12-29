import { and, eq, gte, isNull, lte, not, or, sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import type { SQLiteColumn } from "drizzle-orm/sqlite-core";

import { CLAIM_MARGIN_MS, REDDIT_WAIT } from "../../../core/contract/job-contract.ts";
import { FILL_DEADLINE_MS } from "../../../core/contract/request-waits.ts";
import type { Closing, JobPorts } from "../../../core/jobs/job-outcome.ts";
import { holding, jobIsOpen } from "../../../core/jobs/job-rows.ts";
import {
  enqueueOldestWaitingFetch,
  waitingFetches,
  wokenJobs,
} from "../../../core/jobs/job-waiting.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { ACCOUNT_ROW, redditAccount } from "../../../core/schema/reddit-account-tables.ts";
import type { AccountRow } from "../../../core/schema/reddit-account-tables.ts";
import { jobs } from "../../../core/schema/schema.ts";
import type { JobClaim } from "../../../core/schema/schema.ts";

export const WAIT_CHECK_MS = 300_000;

const WAITING = waitingFetches(REDDIT_WAIT);

const OLDEST_WAITING = sql`(select min(${jobs.id}) from ${jobs} where ${WAITING})`;

function turnIsFree(jobId: number, now: number): SQL | undefined {
  return and(
    eq(redditAccount.id, ACCOUNT_ROW),
    eq(redditAccount.state, "connected"),
    or(
      isNull(redditAccount.busyUntil),
      lte(redditAccount.busyUntil, now),
      eq(redditAccount.busyJob, jobId),
    ),
    or(isNull(redditAccount.limitedUntil), lte(redditAccount.limitedUntil, now)),
    or(
      isNull(redditAccount.windowRemaining),
      gte(redditAccount.windowRemaining, 1),
      isNull(redditAccount.windowResetsAt),
      lte(redditAccount.windowResetsAt, now),
    ),
  );
}

function queueAllows(jobId: number): SQL | undefined {
  return or(
    isNull(redditAccount.queueHead),
    gte(redditAccount.queueHead, jobId),
    not(jobIsOpen(redditAccount.queueHead)),
  );
}

export type TurnRun = JobClaim;

function ownedBy(run: Readonly<Pick<TurnRun, "id" | "attempts">>): SQL | undefined {
  return and(eq(redditAccount.busyJob, run.id), eq(redditAccount.busyAttempt, run.attempts));
}

export function turnHeldBy(run: TurnRun): SQL | undefined {
  return and(eq(redditAccount.state, "connected"), ownedBy(run), holding(run));
}

export async function holdsTurn(
  db: Database,
  run: TurnRun,
  { sealedSession }: Readonly<Pick<AccountRow, "sealedSession">>,
): Promise<boolean> {
  const rows = await db
    .select({ id: redditAccount.id })
    .from(redditAccount)
    .where(
      and(
        eq(redditAccount.id, ACCOUNT_ROW),
        eq(redditAccount.sealedSession, sealedSession),
        turnHeldBy(run),
      ),
    );

  return rows.length === 1;
}

export async function takeTurn(
  db: Database,
  run: TurnRun,
  now: number,
): Promise<AccountRow | null> {
  const jobId = run.id;

  const [taken] = await db
    .update(redditAccount)
    .set({
      busyJob: jobId,
      busyAttempt: run.attempts,
      busyUntil: now + FILL_DEADLINE_MS + CLAIM_MARGIN_MS,
      queueHead: sql`(select min(${jobs.id}) from ${jobs} where ${WAITING} and ${jobs.id} <> ${jobId})`,
    })
    .where(and(turnIsFree(jobId, now), queueAllows(jobId), holding(run)))
    .returning();

  return taken ?? null;
}

export function resumeAt(row: Readonly<AccountRow>, now: number): number {
  const holds = [row.limitedUntil, row.windowRemaining === 0 ? row.windowResetsAt : null].filter(
    (until): until is number => until !== null && until > now,
  );

  return Math.min(now + WAIT_CHECK_MS, holds.length === 0 ? Infinity : Math.max(...holds));
}

function releaseTurn(db: Database, run: TurnRun): BatchItem<"sqlite"> {
  return db
    .update(redditAccount)
    .set({ busyJob: null, busyAttempt: null, busyUntil: null })
    .where(ownedBy(run));
}

function wakeOldest(db: Database, run: TurnRun, now: number): BatchItem<"sqlite"> {
  return wokenJobs(
    db,
    now,
    WAITING,
    eq(jobs.id, sql`${OLDEST_WAITING}`),
    sql`exists (select 1 from ${redditAccount} where ${ownedBy(run)})`,
  );
}

function endTurn(db: Database, run: TurnRun, now: number) {
  return [wakeOldest(db, run, now), releaseTurn(db, run)] as const;
}

function deferTurn(db: Database, run: TurnRun, waits: boolean): BatchItem<"sqlite"> {
  const jobId = run.id;
  const headStays = sql`${redditAccount.queueHead} is not null and ${redditAccount.queueHead} < ${jobId} and ${jobIsOpen(redditAccount.queueHead)}`;
  const holds = ownedBy(run);
  const unlessHeld = (column: SQLiteColumn) => sql`case when ${holds} then null else ${column} end`;

  return db
    .update(redditAccount)
    .set({
      busyJob: unlessHeld(redditAccount.busyJob),
      busyAttempt: unlessHeld(redditAccount.busyAttempt),
      busyUntil: unlessHeld(redditAccount.busyUntil),
      queueHead: waits
        ? sql`case when ${headStays} then ${redditAccount.queueHead} else min(${jobId}, coalesce(${OLDEST_WAITING}, ${jobId})) end`
        : redditAccount.queueHead,
    })
    .where(eq(redditAccount.id, ACCOUNT_ROW));
}

function wakeWhenFree(db: Database, run: TurnRun, now: number): BatchItem<"sqlite"> {
  const takeable = and(turnIsFree(run.id, now), queueAllows(run.id));

  return wokenJobs(
    db,
    now,
    eq(jobs.id, run.id),
    WAITING,
    sql`exists (select 1 from ${redditAccount} where ${takeable})`,
  );
}

export function redditClosing(
  db: Database,
  job: TurnRun,
  how: Closing,
): ReadonlyArray<BatchItem<"sqlite">> {
  return how.kind === "closed"
    ? endTurn(db, job, Date.now())
    : how.wait === REDDIT_WAIT
      ? [deferTurn(db, job, true), wakeWhenFree(db, job, Date.now())]
      : [deferTurn(db, job, false)];
}

export async function redditClosed(
  ports: Readonly<Pick<JobPorts, "db" | "jobs">>,
  job: TurnRun,
  closed: boolean,
): Promise<void> {
  const now = Date.now();

  if (!closed) await ports.db.batch(endTurn(ports.db, job, now));

  await enqueueOldestWaitingFetch(ports, REDDIT_WAIT, now);
}

export function accountIdle(now: number): SQL {
  return sql`not exists (select 1 from ${redditAccount} where ${redditAccount.id} = ${ACCOUNT_ROW} and ${redditAccount.busyUntil} > ${now})`;
}
