import { and, eq } from "drizzle-orm";

import type { SingleCall } from "../contract/job-contract.ts";
import type { Database } from "./database.ts";
import { holding } from "./job-rows.ts";
import { jobs } from "./schema.ts";
import type { JobClaim } from "./schema.ts";

type Holder = JobClaim;

async function marked(
  db: Database,
  job: Holder,
  { from, to }: Readonly<{ from: SingleCall; to: SingleCall }>,
): Promise<boolean> {
  const changed = await db
    .update(jobs)
    .set({ singleCall: to })
    .where(and(eq(jobs.id, job.id), eq(jobs.singleCall, from), holding(job)))
    .returning({ id: jobs.id });

  return changed.length === 1;
}

export function spentSingleCall(db: Database, job: Holder): Promise<boolean> {
  return marked(db, job, { from: "unspent", to: "spent" });
}

export function restoredSingleCall(db: Database, job: Holder): Promise<boolean> {
  return marked(db, job, { from: "spent", to: "unspent" });
}
