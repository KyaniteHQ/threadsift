import { and, eq, exists, isNull, not, or, sql } from "drizzle-orm";
import type { SQL, SQLWrapper } from "drizzle-orm";

import { RUNNING } from "../ai-tasks/ai-task-state.ts";
import { DIGEST_FAILURE_OF_REFUSAL } from "../contract/digest-failure.ts";
import type { DigestFailure } from "../contract/digest-failure.ts";
import { hasOpenJob } from "../jobs/job-rows.ts";
import type { Database } from "../kernel/database.ts";
import { providerSet } from "../kernel/provider-saved.ts";
import { aiTasks, items } from "../schema/schema.ts";
import type { JobRow } from "../schema/schema.ts";
import { hasDigestSource } from "./digest-source.ts";
import { hasDigest } from "./digest-stored.ts";
import { suppliedIdOf } from "./supplied-digest.ts";

type Failure = DigestFailure | null | SQL<DigestFailure>;

function setMarker(
  db: Database,
  itemId: number | Readonly<SQLWrapper>,
  failure: Failure,
  condition: Readonly<SQLWrapper>,
) {
  return db
    .update(items)
    .set({ digestMarker: failure })
    .where(and(eq(items.id, itemId), sql`${condition}`));
}

function whileDigestOpen() {
  return exists(hasOpenJob("digest"));
}

export function markDigest(
  db: Database,
  itemId: number | Readonly<SQLWrapper>,
  failure: DigestFailure | null,
) {
  return setMarker(db, itemId, failure, whileDigestOpen());
}

export function markerCleared(db: Database, itemId: number) {
  return setMarker(db, itemId, null, sql`1`);
}

function failureOfLastTask(jobId: number): SQL<DigestFailure> {
  const refusals = DIGEST_FAILURE_OF_REFUSAL.map(
    ([refusal, failure]) => sql`when ${refusal} then ${failure}`,
  );

  return sql<DigestFailure>`case (select ${aiTasks.refusal} from ${aiTasks} where ${aiTasks.jobId} = ${jobId} and not (${RUNNING}) order by ${aiTasks.id} desc limit 1) ${sql.join(refusals, sql` `)} else 'gave-up' end`;
}

export function markAttemptsSpent(
  db: Database,
  job: Readonly<Pick<JobRow, "id" | "itemId" | "attemptSupplied">>,
) {
  const supplied = suppliedIdOf();
  const closingOpensNoJob = or(
    isNull(supplied),
    not(hasDigestSource()),
    sql`${supplied} is ${job.attemptSupplied}`,
  );

  return setMarker(
    db,
    sql`${job.itemId}`,
    failureOfLastTask(job.id),
    and(whileDigestOpen(), closingOpensNoJob) ?? sql`0`,
  );
}

export function keptNotUpdated(
  db: Database,
  itemId: number | Readonly<SQLWrapper>,
  failure: Exclude<Failure, null>,
  when: Readonly<SQLWrapper> = sql`1`,
) {
  const kept = hasDigest(items.id);

  return [
    markDigest(db, itemId, null),
    setMarker(db, itemId, failure, and(kept, sql`${when}`) ?? sql`0`),
  ] as const;
}

export function unusableInput(db: Database, itemId: number, failure: DigestFailure) {
  return [
    ...keptNotUpdated(db, itemId, failure),
    setMarker(db, itemId, failure, and(whileDigestOpen(), providerSet()) ?? sql`0`),
  ] as const;
}
