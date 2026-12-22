import { and, eq, ne, sql } from "drizzle-orm";

import { GROK_BOT_EXECUTOR } from "./ai-task-state.ts";
import type { Database } from "./database.ts";
import { holding } from "./job-rows.ts";
import { aiTasks, jobs } from "./schema.ts";
import type { JobClaim } from "./schema.ts";

export interface Admission {
  readonly job: JobClaim;
  readonly context: string;
}

type Owner = Readonly<{ job: JobClaim; singleCall: boolean }>;

export function admissionFor(owner: Owner | null): Admission | null {
  return owner?.singleCall === true
    ? { job: owner.job, context: JSON.stringify({ admission: crypto.randomUUID() }) }
    : null;
}

export function ownedCall({ job, singleCall }: Owner) {
  if (!singleCall) return holding(job);
  return sql`${holding(job)} and exists (select 1 from ${jobs} where ${jobs.id} = ${job.id} and ${jobs.singleCall} = 'unspent')`;
}

export function spendCall(db: Database, job: JobClaim) {
  return db.update(jobs).set({ singleCall: "spent" }).where(eq(jobs.id, job.id));
}

export function admittedTask({ job, context }: Admission) {
  return and(
    eq(aiTasks.jobId, job.id),
    eq(aiTasks.attempts, job.attempts + 1),
    eq(aiTasks.context, context),
    eq(aiTasks.purpose, "work"),
    eq(aiTasks.kind, "related_pick"),
    ne(aiTasks.executor, GROK_BOT_EXECUTOR),
  );
}

export function refundCall(db: Database, admission: Admission) {
  const { job } = admission;
  return db
    .update(jobs)
    .set({ singleCall: "unspent" })
    .where(
      and(
        eq(jobs.id, job.id),
        eq(jobs.singleCall, "spent"),
        holding(job),
        sql`exists (select 1 from ${aiTasks} where ${admittedTask(admission)} and ${aiTasks.state} = 'failed'
      and ${aiTasks.id} = (select max(id) from ${aiTasks} where job_id = ${job.id}))`,
      ),
    );
}
