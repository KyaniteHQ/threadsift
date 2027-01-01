import { eq, sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";

import { MINUTE_MS } from "../../../core/contract/time-units.ts";
import { claimingRun, endedRuns } from "../../../core/jobs/scheduled-run.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { bestEffort } from "../../../core/kernel/failure-log.ts";
import { evenIfOvertaken, guardHolds, holdsNoRow } from "../../../core/kernel/guards.ts";
import { longAgo } from "../../../core/kernel/sql-expressions.ts";
import { libraryRead, showsLibrary } from "../../../core/library-hold/library-identity.ts";
import { holdsNoRestore } from "../../../core/library-hold/restore-hold.ts";
import { databaseIdentity, scheduledRuns } from "../../../core/schema/schema.ts";

const LEASE_PREFIX = "x-check-lease:";

const LEASE_MS = 16 * MINUTE_MS;

export interface CheckLease {
  readonly task: string;
  readonly library: string;
}

export class LeaseLost extends Error {}

const LEASE_ROWS = sql`${scheduledRuns.task} glob ${LEASE_PREFIX + "*"}`;

export function holdsCheckLease(lease: Readonly<CheckLease>): SQL {
  return sql`${showsLibrary(lease.library)} and exists (select 1 from ${scheduledRuns} where ${scheduledRuns.task} = ${lease.task})`;
}

export function openLibrary(db: Database, library: string): SQL {
  return sql`${showsLibrary(library)} and ${holdsNoRestore(db)}`;
}

export function holdsOpenLibrary(db: Database, lease: Readonly<CheckLease>): SQL {
  return sql`${holdsCheckLease(lease)} and ${holdsNoRestore(db)}`;
}

export function sameLibraryOpen(db: Database, lease: Readonly<CheckLease>): Promise<boolean> {
  return guardHolds(db, holdsOpenLibrary(db, lease));
}

export async function requireCheckLease(db: Database, lease: Readonly<CheckLease>): Promise<void> {
  if (!(await sameLibraryOpen(db, lease))) throw new LeaseLost();
}

export async function underCheckLease<Result>(
  db: Database,
  now: number,
  work: (lease: Readonly<CheckLease>) => Promise<Result>,
  when: SQL = sql`true`,
): Promise<Result | null> {
  const task = LEASE_PREFIX + crypto.randomUUID();
  const [, claimed, [library]] = await db.batch([
    endedRuns(db, sql`${LEASE_ROWS} and ${longAgo(scheduledRuns.lastRunAt, LEASE_MS, now)}`),
    claimingRun(
      db,
      task,
      now,
      LEASE_MS,
      sql`${holdsNoRow(db, scheduledRuns, LEASE_ROWS)} and exists (select 1 from ${databaseIdentity}) and (${when})`,
    ),
    libraryRead(db),
  ] as const);

  if (claimed.length === 0) return null;

  try {
    return library === undefined ? null : await work({ task, library: library.value });
  } catch (error) {
    if (error instanceof LeaseLost) return null;

    throw error;
  } finally {
    await bestEffort({ event: "x-check-lease-not-released", fields: {} }, () =>
      evenIfOvertaken(endedRuns(db, eq(scheduledRuns.task, task))),
    );
  }
}
