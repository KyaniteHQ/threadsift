import { and, eq, sql } from "drizzle-orm";
import type { SQLWrapper } from "drizzle-orm";

import { cutOffTasks, givenUpTasks, supersededTasks } from "../ai-tasks/ai-task-lifecycle.ts";
import { CLI_EXECUTOR, GROK_BOT_EXECUTOR, OPEN, RUNNING } from "../ai-tasks/ai-task-state.ts";
import { AI_JOB_KINDS, INTAKE_JOB_KINDS } from "../contract/job-contract.ts";
import type { JobKind } from "../contract/job-contract.ts";
import type { Database } from "../kernel/database.ts";
import { inArray } from "../kernel/sql-expressions.ts";
import { jobIs, jobOpen } from "../schema/job-tables.ts";
import { listed } from "../schema/schema-checks.ts";
import { aiTasks, jobs } from "../schema/schema.ts";
import type { JobRow } from "../schema/schema.ts";
import type { JobCurrency, JobWrites } from "./job-outcome.ts";
import { jobsOfRun, openJobsWhere } from "./job-rows.ts";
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
): JobWrites {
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

const hasTask = (executor: string, state: Readonly<SQLWrapper>) =>
  sql`exists (select 1 from ${aiTasks} where ${aiTasks.jobId} = ${jobs.id} and ${aiTasks.executor} = ${executor} and ${state})`;

const AI_WORK_NOT_AT_THE_BOT = sql`${jobs.kind} in (${listed(AI_JOB_KINDS)}) and (not ${hasTask(GROK_BOT_EXECUTOR, OPEN)} or ${hasTask(CLI_EXECUTOR, RUNNING)})`;

export async function runningGivenBack(db: Database, which: "all" | "ai-work"): Promise<void> {
  const givenBack = db.select({ id: jobs.id }).from(jobs).where(jobIs("queued"));

  await db.batch([
    db
      .update(jobs)
      .set({ state: "queued", claimExpires: null })
      .where(which === "all" ? jobIs("running") : and(jobIs("running"), AI_WORK_NOT_AT_THE_BOT)),
    cutOffTasks(db, inArray(aiTasks.jobId, givenBack)),
  ]);
}

interface MatchingJobs {
  readonly kind: JobKind;
  readonly itemId?: number;
  readonly when?: Readonly<SQLWrapper>;
}

export function closeMatchingJobs(db: Database, { kind, itemId, when }: Readonly<MatchingJobs>) {
  const which = and(
    eq(jobs.kind, kind),
    itemId === undefined ? undefined : eq(jobs.itemId, itemId),
    when && sql`(${when})`,
  );

  return [
    supersededTasks(db, inArray(aiTasks.jobId, openJobsWhere(db, which))),
    closeJobs(db, which),
  ] as const;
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
