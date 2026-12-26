import { and, eq, inArray, isNotNull, sql } from "drizzle-orm";
import type { SQLWrapper } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";

import { givenUpTasks, supersededTasks } from "../ai-tasks/ai-task-lifecycle.ts";
import { INTAKE_JOB_KINDS } from "../contract/job-contract.ts";
import type { JobKind } from "../contract/job-contract.ts";
import type { Database } from "../kernel/database.ts";
import { jobOpen } from "../schema/job-tables.ts";
import { aiTasks, jobs } from "../schema/schema.ts";
import type { JobRow } from "../schema/schema.ts";
import type { JobCurrency } from "./job-outcome.ts";
import { jobsOfRun } from "./job-rows.ts";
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

interface MatchingJobs {
  readonly kind: JobKind;
  readonly itemIds?: number | Readonly<SQLWrapper>;
  readonly topicId?: number;
  readonly calledOnce?: true;
  readonly when?: Readonly<SQLWrapper>;
}

export function closeMatchingJobs(
  db: Database,
  { kind, itemIds, topicId, calledOnce, when }: Readonly<MatchingJobs>,
) {
  const which = and(
    eq(jobs.kind, kind),
    itemIds === undefined ? undefined : sql`${jobs.itemId} in (${itemIds})`,
    topicId === undefined ? undefined : eq(jobs.topicId, topicId),
    calledOnce && isNotNull(jobs.singleCall),
    when && sql`(${when})`,
  );
  const matching = db.select({ id: jobs.id }).from(jobs).where(and(which, jobOpen()));

  return [supersededTasks(db, inArray(aiTasks.jobId, matching)), closeJobs(db, which)] as const;
}

export function closeRunJobs(db: Database, kind: RunJobKind, runId: number) {
  return closeJobs(db, jobsOfRun(kind, runId));
}

export function closeIntakeJobs(
  db: Database,
  itemId: Readonly<SQLWrapper>,
  { answering }: Readonly<{ answering?: number }> = {},
) {
  const ofItem = and(eq(jobs.itemId, sql`${itemId}`), inArray(jobs.kind, INTAKE_JOB_KINDS));
  const itemJobs = db.select({ id: jobs.id }).from(jobs).where(ofItem);

  return {
    superseded: supersededTasks(
      db,
      sql`${inArray(aiTasks.jobId, itemJobs)} and ${aiTasks.id} is not ${answering ?? null}`,
    ),
    closed: closeJobs(db, ofItem),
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
