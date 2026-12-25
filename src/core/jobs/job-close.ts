import { and, eq, inArray, sql } from "drizzle-orm";
import type { SQLWrapper } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";

import { givenUpTasks, supersededTasks } from "../ai-tasks/ai-task-rows.ts";
import { INTAKE_JOB_KINDS } from "../contract/job-contract.ts";
import type { ResultOf } from "../kernel/batch-results.ts";
import type { Database } from "../kernel/database.ts";
import { jobOpen } from "../schema/job-tables.ts";
import { aiTasks, items, jobs, xVerifications } from "../schema/schema.ts";
import type { JobRow } from "../schema/schema.ts";
import { pageDiscarded } from "./captured-page.ts";
import type { JobCurrency } from "./job-outcome.ts";
import { jobsOfRun, openingItemJob } from "./job-rows.ts";
import type { RunJobKind } from "./job-rows.ts";

const CLOSED_JOB = {
  state: "done",
  claimExpires: null,
  waitReason: null,
  attemptGeneration: null,
  attemptSupplied: null,
  staleRequeues: 0,
} as const;

export function closeJob(
  db: Database,
  job: Readonly<Pick<JobRow, "id">>,
  attempts: number,
): ReadonlyArray<BatchItem<"sqlite">> {
  return [
    db
      .update(jobs)
      .set({ ...CLOSED_JOB, attempts })
      .where(eq(jobs.id, job.id)),
    ...givenUpTasks(db, eq(aiTasks.jobId, job.id)),
  ];
}

function closeJobs(db: Database, which: Readonly<SQLWrapper> | undefined) {
  return db.update(jobs).set(CLOSED_JOB).where(and(which, jobOpen()));
}

export function closeMatchingJobs(db: Database, which: Readonly<SQLWrapper>) {
  const matching = db.select({ id: jobs.id }).from(jobs).where(and(which, jobOpen()));

  return [supersededTasks(db, inArray(aiTasks.jobId, matching)), closeJobs(db, which)] as const;
}

export function closeRunJobs(db: Database, kind: RunJobKind, runId: number) {
  return closeJobs(db, jobsOfRun(kind, runId));
}

export function closeItemJobs(
  db: Database,
  itemId: Readonly<SQLWrapper>,
  { answering }: Readonly<{ answering?: number }> = {},
) {
  const ofItem = and(eq(jobs.itemId, sql`${itemId}`), inArray(jobs.kind, INTAKE_JOB_KINDS));
  const itemJobs = db.select({ id: jobs.id }).from(jobs).where(ofItem);

  return [
    supersededTasks(
      db,
      sql`${inArray(aiTasks.jobId, itemJobs)} and ${aiTasks.id} is not ${answering ?? null}`,
    ),
    closeJobs(db, ofItem),
    pageDiscarded(db, itemId),
    db.delete(xVerifications).where(eq(xVerifications.itemId, sql`${itemId}`)),
  ] as const;
}

export function restartedItemRead(
  db: Database,
  itemId: number,
  { address, now }: Readonly<{ address: string; now: number }>,
) {
  const [superseded, closed, ...discarded] = closeItemJobs(db, sql`${itemId}`);
  const reopened = openingItemJob(db, {
    kind: "fetch",
    address,
    now,
    where: sql`${items.id} = ${itemId} and changes() > 0`,
  });

  return {
    writes: [superseded, closed, reopened, ...discarded] as const,
    opened: (resultOf: ResultOf) => resultOf(reopened),
  };
}

export function closeVerifyJob(db: Database, itemId: number) {
  return closeJobs(db, and(eq(jobs.itemId, itemId), eq(jobs.kind, "x_verify")));
}

export async function discardTask(
  db: Database,
  currency: JobCurrency | undefined,
  cause: Parameters<JobCurrency["discard"]>[0],
): Promise<void> {
  const [first, ...rest] = currency?.discard(cause) ?? [];

  if (first !== undefined) await db.batch([first, ...rest]);
}
