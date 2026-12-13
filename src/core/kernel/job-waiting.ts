import { and, asc, eq, lte, sql } from "drizzle-orm";
import type { SQL, SQLWrapper } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";

import { GROK_BOT_WAIT, INTAKE_JOB_KINDS, ITEM_JOB_KINDS } from "../contract/job-contract.ts";
import type { WaitReason } from "../contract/job-contract.ts";
import { GROK_BOT_EXECUTOR, UNANSWERED, answeredOrClosed } from "./ai-task-state.ts";
import type { Database } from "./database.ts";
import { guardedBatch } from "./guards.ts";
import type { DeferredOutcome, JobPorts } from "./job-outcome.ts";
import { enqueueRows, hasOpenJob } from "./job-rows.ts";
import { jobIs, jobOpen } from "./job-tables.ts";
import { listed } from "./schema-checks.ts";
import { aiTasks, items, jobs } from "./schema.ts";

export function waitingFor(reason?: WaitReason): SQL {
  return reason === undefined
    ? sql`${jobIs("queued")} and ${jobs.waitReason} is not null`
    : sql`${jobIs("queued")} and ${jobs.waitReason} = ${reason}`;
}

const WAITING_JOB = sql`${jobs.itemId} = ${items.id} and ${jobs.kind} in (${listed(INTAKE_JOB_KINDS)}) and ${waitingFor()}`;

export const WAIT_VIEW_COLUMNS = {
  waitReason:
    sql<WaitReason | null>`(select ${jobs.waitReason} from ${jobs} where ${WAITING_JOB})`.as(
      "wait_reason",
    ),
  retryAt: sql<number | null>`(select ${jobs.nextAttemptAt} from ${jobs} where ${WAITING_JOB})`.as(
    "retry_at",
  ),
};

export function wokenJobs(
  db: Database,
  now: number,
  first: SQL,
  ...rest: ReadonlyArray<SQLWrapper | undefined>
) {
  return db
    .update(jobs)
    .set({ nextAttemptAt: now })
    .where(and(first, ...rest));
}

export function deferredDue(
  until: number,
  { unlessOpen, readyWhen }: Readonly<Pick<DeferredOutcome, "unlessOpen" | "readyWhen">> = {},
): number | SQL {
  const now = Date.now();

  const due =
    unlessOpen === undefined
      ? until
      : sql`case when ${answeredOrClosed(unlessOpen.taskId)} or not coalesce((${unlessOpen.current}), 0) then ${now} else min(${until}, coalesce((select ${aiTasks.deadline} from ${aiTasks} where ${aiTasks.id} = ${unlessOpen.taskId}), ${until})) end`;

  return readyWhen === undefined ? due : sql`case when ${readyWhen} then ${now} else ${due} end`;
}

const CALLER_DIGEST_PENDING = sql`${jobs.kind} = 'digest' and ${jobs.waitReason} is null and exists (select 1 from ${items} where ${items.id} = ${jobs.itemId} and ${items.pendingDigest} is not null)`;

export const CALLER_DIGEST_READY = sql`${CALLER_DIGEST_PENDING} and not exists ${hasOpenJob("fetch", jobs.itemId)}`;

export function wokenCallerDigests(
  db: Database,
  { itemId, now }: Readonly<{ itemId: number | Readonly<SQLWrapper>; now: number }>,
) {
  return wokenJobs(
    db,
    now,
    jobIs("queued"),
    sql`${jobs.itemId} = ${itemId}`,
    sql`${jobs.nextAttemptAt} > ${now}`,
    CALLER_DIGEST_PENDING,
  );
}

export function wokenJob(db: Database, jobId: number, now: number, when?: Readonly<SQLWrapper>) {
  return wokenJobs(db, now, eq(jobs.id, jobId), jobOpen(), when && sql`${when}`);
}

export type MovedInput =
  | { readonly kind: "item-content"; readonly itemId: number | Readonly<SQLWrapper> }
  | { readonly kind: "library" };

function jobsReading(moved: MovedInput): SQL {
  return moved.kind === "item-content"
    ? sql`${jobs.kind} = 'digest' and ${jobs.itemId} = ${moved.itemId}`
    : sql`${jobs.kind} not in (${listed(ITEM_JOB_KINDS)})`;
}

const AWAITS_ANSWER = sql`exists (select 1 from ${aiTasks} where ${aiTasks.jobId} = ${jobs.id} and ${aiTasks.executor} = ${GROK_BOT_EXECUTOR} and ${UNANSWERED})`;

export function wokenBotWaits(
  db: Database,
  {
    moved,
    now,
    when = sql`1`,
  }: Readonly<{ moved: MovedInput; now: number; when?: Readonly<SQLWrapper> }>,
) {
  return wokenJobs(
    db,
    now,
    waitingFor(GROK_BOT_WAIT),
    sql`${jobs.nextAttemptAt} > ${now}`,
    AWAITS_ANSWER,
    jobsReading(moved),
    sql`${when}`,
  );
}

export async function enqueueWoken(
  ports: Readonly<Pick<JobPorts, "db" | "jobs">>,
  now: number,
  where: SQL,
  which: "oldest" | "all",
): Promise<void> {
  const due = ports.db
    .select({ id: jobs.id })
    .from(jobs)
    .where(and(where, lte(jobs.nextAttemptAt, now)))
    .orderBy(asc(jobs.id));

  await enqueueRows(ports, await (which === "oldest" ? due.limit(1) : due));
}

export function waitingFetches(reason: WaitReason): SQL {
  return sql`(${eq(jobs.kind, "fetch")} and ${waitingFor(reason)})`;
}

export async function wakeWaitingFetches(
  ports: Readonly<Pick<JobPorts, "db" | "jobs">>,
  reason: WaitReason,
  {
    writes,
    when,
    held = sql`1`,
    now,
  }: Readonly<{
    writes: readonly [BatchItem<"sqlite">, ...Array<BatchItem<"sqlite">>];
    when?: SQL | undefined;
    held?: SQL | undefined;
    now: number;
  }>,
): Promise<void> {
  const waiting = waitingFetches(reason);
  const written = await guardedBatch(ports.db, held, [
    ...writes,
    wokenJobs(ports.db, now, waiting, when),
  ]);

  if (written) await enqueueWoken(ports, now, waiting, "all");
}
