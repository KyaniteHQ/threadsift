import { eq, sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";

import { MINUTE_MS } from "../../../core/contract/time-units.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { bestEffort } from "../../../core/kernel/failure-log.ts";
import { guardHolds, holdsNoRow } from "../../../core/kernel/guards.ts";
import { scheduledRuns } from "../../../core/kernel/schema.ts";
import { claimingRun } from "../../wiki/core/scheduled-claim.ts";

const LEASE_PREFIX = "x-check-lease:";

const LEASE_MS = 16 * MINUTE_MS;

export interface CheckLease {
  readonly task: string;
}

export class LeaseLost extends Error {}

const LEASE_ROWS = sql`${scheduledRuns.task} glob ${LEASE_PREFIX + "*"}`;

export function holdsCheckLease(lease: Readonly<CheckLease>): SQL {
  return sql`exists (select 1 from ${scheduledRuns} where ${scheduledRuns.task} = ${lease.task})`;
}

export function checkLeaseHeld(db: Database, lease: Readonly<CheckLease>): Promise<boolean> {
  return guardHolds(db, holdsCheckLease(lease));
}

export async function requireCheckLease(db: Database, lease: Readonly<CheckLease>): Promise<void> {
  if (!(await checkLeaseHeld(db, lease))) throw new LeaseLost();
}

export async function underCheckLease<Result>(
  db: Database,
  now: number,
  work: (lease: Readonly<CheckLease>) => Promise<Result>,
): Promise<Result | null> {
  const lease: CheckLease = { task: LEASE_PREFIX + crypto.randomUUID() };
  const [, claimed] = await db.batch([
    db
      .delete(scheduledRuns)
      .where(sql`${LEASE_ROWS} and ${scheduledRuns.lastRunAt} <= ${now - LEASE_MS}`),
    claimingRun(db, lease.task, now, LEASE_MS, holdsNoRow(db, scheduledRuns, LEASE_ROWS)),
  ] as const);

  if (claimed.length === 0) return null;

  try {
    return await work(lease);
  } catch (error) {
    if (error instanceof LeaseLost) return null;

    throw error;
  } finally {
    await bestEffort({ event: "x-check-lease-not-released", fields: {} }, () =>
      db.delete(scheduledRuns).where(eq(scheduledRuns.task, lease.task)),
    );
  }
}
