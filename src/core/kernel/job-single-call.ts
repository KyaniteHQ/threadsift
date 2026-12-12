import { and, eq } from "drizzle-orm";

import { SINGLE_MODEL_CALL, SINGLE_MODEL_CALL_USED } from "../contract/job-contract.ts";
import type { Database } from "./database.ts";
import { holding } from "./job-rows.ts";
import { jobs } from "./schema.ts";
import type { JobRow } from "./schema.ts";

type Holder = Readonly<Pick<JobRow, "id" | "attempts" | "attemptGeneration">>;

export type SingleCall = "ordinary" | "unspent" | "spent";

export function singleCallOf({ kind, page }: Readonly<Pick<JobRow, "kind" | "page">>): SingleCall {
  if (kind !== "related_pick") return "ordinary";

  if (page === SINGLE_MODEL_CALL) return "unspent";

  return page === SINGLE_MODEL_CALL_USED ? "spent" : "ordinary";
}

async function marked(
  db: Database,
  job: Holder,
  { from, to }: Readonly<{ from: string; to: string }>,
): Promise<boolean> {
  const changed = await db
    .update(jobs)
    .set({ page: to })
    .where(and(eq(jobs.id, job.id), eq(jobs.page, from), holding(job)))
    .returning({ id: jobs.id });

  return changed.length === 1;
}

export function spentSingleCall(db: Database, job: Holder): Promise<boolean> {
  return marked(db, job, { from: SINGLE_MODEL_CALL, to: SINGLE_MODEL_CALL_USED });
}

export function restoredSingleCall(db: Database, job: Holder): Promise<boolean> {
  return marked(db, job, { from: SINGLE_MODEL_CALL_USED, to: SINGLE_MODEL_CALL });
}
