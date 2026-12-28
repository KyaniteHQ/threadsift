import { and, asc, eq, lte, ne, sql } from "drizzle-orm";
import type { SQL, SQLWrapper } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";

import {
  GROK_BOT_EXECUTOR,
  UNANSWERED,
  answeredOrClosed,
  readsItem,
} from "../ai-tasks/ai-task-state.ts";
import {
  AI_WORK,
  GROK_BOT_WAIT,
  INTAKE_JOB_KINDS,
  ITEM_JOB_KINDS,
  JOB_KINDS,
} from "../contract/job-contract.ts";
import type { JobKind, WaitReason } from "../contract/job-contract.ts";
import { resultsOf } from "../kernel/batch-results.ts";
import type { ResultOf } from "../kernel/batch-results.ts";
import type { Database } from "../kernel/database.ts";
import { guardedResults } from "../kernel/guards.ts";
import { jobIs, jobOpen } from "../schema/job-tables.ts";
import { listed } from "../schema/schema-checks.ts";
import { aiTasks, items, jobs } from "../schema/schema.ts";
import type { DeferredOutcome, JobPorts } from "./job-outcome.ts";
import { enqueueRows } from "./job-rows.ts";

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

export function fetchRunning(itemId: Readonly<SQLWrapper>) {
  return sql`exists (select 1 from ${jobs} where ${jobs.itemId} = ${itemId} and ${jobs.kind} = 'fetch' and ${jobs.state} = 'running')`;
}

export function wokenJob(db: Database, jobId: number, now: number, when?: Readonly<SQLWrapper>) {
  return wokenJobs(db, now, eq(jobs.id, jobId), jobOpen(), when && sql`${when}`);
}

export async function wakeJob(
  ports: Readonly<Pick<JobPorts, "db" | "jobs">>,
  jobId: number,
): Promise<void> {
  await enqueueRows(ports, await wokenJob(ports.db, jobId, Date.now()).returning({ id: jobs.id }));
}

export function wokenWaits(
  db: Database,
  reason: WaitReason,
  now: number,
  { except }: Readonly<{ except?: JobKind }> = {},
) {
  return wokenJobs(db, now, waitingFor(reason), except && ne(jobs.kind, except));
}

const AI_JOB_KINDS = JOB_KINDS.filter((kind) => AI_WORK[kind]);

export function wokenProviderRetries(db: Database, now: number) {
  return wokenJobs(
    db,
    now,
    jobIs("queued"),
    sql`${jobs.kind} in (${listed(AI_JOB_KINDS)})`,
    sql`${jobs.waitReason} is null`,
    sql`${jobs.nextAttemptAt} > ${now}`,
  );
}

type MovedInput =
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

export function wokenBotReaders(db: Database, itemId: number, now: number) {
  return wokenTaskJobs(db, readsItem(itemId), now);
}

export function wokenTaskJobs(db: Database, task: Readonly<SQLWrapper>, now: number) {
  return wokenJobs(
    db,
    now,
    waitingFor(GROK_BOT_WAIT),
    sql`exists (select 1 from ${aiTasks} where ${aiTasks.jobId} = ${jobs.id} and ${task})`,
  );
}

export async function enqueueOldestWaitingFetch(
  ports: Readonly<Pick<JobPorts, "db" | "jobs">>,
  reason: WaitReason,
  now: number,
): Promise<void> {
  const due = await ports.db
    .select({ id: jobs.id })
    .from(jobs)
    .where(and(waitingFetches(reason), lte(jobs.nextAttemptAt, now)))
    .orderBy(asc(jobs.id))
    .limit(1);

  await enqueueRows(ports, due);
}

export function waitingFetches(...reasons: ReadonlyArray<WaitReason>): SQL {
  return sql`(${eq(jobs.kind, "fetch")} and ${waitingFor()} and ${jobs.waitReason} in (${listed(reasons)}))`;
}

export async function writeWakingFetches(
  ports: Readonly<Pick<JobPorts, "db" | "jobs">>,
  reasons: WaitReason | ReadonlyArray<WaitReason>,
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
): Promise<ResultOf | null> {
  const woken = wokenJobs(ports.db, now, waitingFetches(...[reasons].flat()), when).returning({
    id: jobs.id,
  });
  const batch = [...writes, woken];
  const results = await guardedResults(ports.db, held, batch);

  if (results === null) return null;

  const resultOf = resultsOf(batch, results);

  await enqueueRows(ports, resultOf(woken));

  return resultOf;
}
