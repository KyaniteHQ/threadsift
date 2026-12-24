import { eq, sql } from "drizzle-orm";

import type { Database } from "./database.ts";
import { holding } from "./job-rows.ts";
import { jobs } from "./schema.ts";
import type { JobClaim } from "./schema.ts";

export function ownedCall({ job, singleCall }: Readonly<{ job: JobClaim; singleCall: boolean }>) {
  if (!singleCall) return holding(job);
  return sql`${holding(job)} and exists (select 1 from ${jobs} where ${jobs.id} = ${job.id} and ${jobs.singleCall} = 'unspent')`;
}

export function spendCall(db: Database, job: JobClaim) {
  return db.update(jobs).set({ singleCall: "spent" }).where(eq(jobs.id, job.id));
}
