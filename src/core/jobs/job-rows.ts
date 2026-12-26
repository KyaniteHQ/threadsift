import { and, eq, sql } from "drizzle-orm";
import type { SQL, SQLWrapper } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import { alias } from "drizzle-orm/sqlite-core";
import type { SQLiteTable } from "drizzle-orm/sqlite-core";

import { IMAGE_STEM, ITEM_FILES_ROOT, POST_TEXT_STEM } from "../contract/file-keys.ts";
import { ITEM_JOB_KINDS } from "../contract/job-contract.ts";
import type {
  IntakeJobKind,
  JobKind,
  JobKindAbout,
  JobState,
  WaitReason,
} from "../contract/job-contract.ts";
import { resultsOf } from "../kernel/batch-results.ts";
import type { ResultOf } from "../kernel/batch-results.ts";
import type { Database } from "../kernel/database.ts";
import { bestEffort } from "../kernel/failure-log.ts";
import { guardedResults } from "../kernel/guards.ts";
import { jobIs, jobOpen } from "../schema/job-tables.ts";
import { literal } from "../schema/schema-checks.ts";
import { exportRuns, items, jobs, restoreRuns, topics } from "../schema/schema.ts";
import type { JobClaim } from "../schema/schema.ts";
import type { ClaimedRow, JobPorts } from "./job-outcome.ts";

interface AttemptColumns {
  readonly itemId: SQLWrapper;
  readonly id: SQLWrapper;
  readonly attempts: SQLWrapper;
}

function attemptFileKeys({ itemId, id, attempts }: Readonly<AttemptColumns>) {
  const folder = sql`${literal(ITEM_FILES_ROOT)} || ${itemId} || '/'`;

  return {
    postText: sql<string>`${folder} || ${literal(POST_TEXT_STEM)} || ${id} || '-' || ${attempts} || '.md'`,
    imagePrefix: sql<string>`${folder} || ${literal(IMAGE_STEM)} || ${id} || '-' || ${attempts} || '-'`,
  };
}

export const ATTEMPT_FILES = attemptFileKeys(jobs);

const QUEUED = "queued" satisfies JobState;

const openJobs = alias(jobs, "open_jobs");

export function jobIsOpen(id: number | SQLWrapper): SQL {
  return sql`exists (select 1 from ${jobs} where ${jobs.id} = ${id} and ${jobOpen()})`;
}

export function hasOpenJob(kind?: JobKind, itemId?: Readonly<SQLWrapper>): SQL {
  return hasOpenJobOf(kind === undefined ? ITEM_JOB_KINDS : [kind], itemId);
}

function openJobsFrom(selected: SQL, kinds: ReadonlyArray<JobKind>, itemId: Readonly<SQLWrapper>) {
  return sql`(select ${selected} from ${jobs} as open_jobs where ${openJobs.itemId} = ${itemId} and ${jobOpen(openJobs.state)} and ${openJobs.kind} in (${sql.join(
    kinds.map((each) => sql`${each}`),
    sql`, `,
  )}))`;
}

export function hasOpenJobOf(
  kinds: ReadonlyArray<JobKind>,
  itemId: Readonly<SQLWrapper> = sql`${items.id}`,
): SQL {
  return sql`exists ${openJobsFrom(sql`1`, kinds, itemId)}`;
}

export function openItemJobKinds(itemId: Readonly<SQLWrapper>) {
  return openJobsFrom(sql`group_concat(distinct ${openJobs.kind})`, ITEM_JOB_KINDS, itemId);
}

export function holding(job: JobClaim) {
  return sql`exists (select 1 from ${jobs} where ${jobs.id} = ${job.id} and ${jobIs("running")} and ${jobs.attempts} = ${job.attempts} and ${jobs.attemptGeneration} is ${job.attemptGeneration} and ${jobs.attemptSupplied} is ${job.attemptSupplied})`;
}

export type OpenedJobs = ReadonlyArray<Readonly<{ id: number }>>;

export type OpeningWrite = ReturnType<typeof insertedJobs>;

export async function guardedOpenings(
  db: Database,
  condition: Readonly<SQLWrapper>,
  {
    before,
    opening: openings,
    after = [],
  }: Readonly<{
    before: ReadonlyArray<BatchItem<"sqlite">>;
    opening: ReadonlyArray<OpeningWrite>;
    after?: ReadonlyArray<BatchItem<"sqlite">>;
  }>,
): Promise<OpenedJobs | null> {
  const writes = [...before, ...openings, ...after];
  const results = await guardedResults(db, condition, writes);

  return results === null ? null : openedBy(openings, resultsOf(writes, results));
}

export function openedBy(openings: ReadonlyArray<OpeningWrite>, resultOf: ResultOf) {
  return openings.flatMap((opening) => resultOf(opening));
}

export type RunJobKind = JobKindAbout<"export" | "restore">;

interface Subject {
  readonly itemId?: Readonly<SQLWrapper>;
  readonly topicId?: Readonly<SQLWrapper>;
  readonly exportId?: Readonly<SQLWrapper>;
  readonly restoreId?: Readonly<SQLWrapper>;
}

interface Queued {
  readonly kind: JobKind;
  readonly nextAttemptAt: number;
  readonly address?: string | Readonly<SQLWrapper> | undefined;
}

function queuedRow(
  { itemId, topicId, exportId, restoreId }: Readonly<Subject>,
  { kind, nextAttemptAt, address }: Readonly<Queued>,
) {
  return {
    id: sql<null>`null`.as("id"),
    kind: sql<JobKind>`${kind}`.as("kind"),
    itemId: sql<number | null>`${itemId ?? null}`.as("item_id"),
    topicId: sql<number | null>`${topicId ?? null}`.as("topic_id"),
    exportId: sql<number | null>`${exportId ?? null}`.as("export_id"),
    restoreId: sql<number | null>`${restoreId ?? null}`.as("restore_id"),
    address: sql<string | null>`${address ?? null}`.as("address"),
    state: sql<typeof QUEUED>`${literal(QUEUED)}`.as("state"),
    attempts: sql<number>`0`.as("attempts"),
    staleRequeues: sql<number>`0`.as("stale_requeues"),
    attemptGeneration: sql<null>`null`.as("attempt_generation"),
    attemptSupplied: sql<null>`null`.as("attempt_supplied"),
    nextAttemptAt: sql<number>`${nextAttemptAt}`.as("next_attempt_at"),
    claimExpires: sql<null>`null`.as("claim_expires"),
    waitReason: sql<WaitReason | null>`null`.as("wait_reason"),
    singleCall: sql<null>`null`.as("single_call"),
  };
}

type ItemOpening =
  | { readonly kind: IntakeJobKind; readonly address: string | Readonly<SQLWrapper> }
  | {
      readonly kind: Exclude<JobKindAbout<"item">, IntakeJobKind>;
      readonly address?: undefined;
    };

interface Opening {
  readonly from: SQLiteTable | SQL;
  readonly subject: Subject;
  readonly queued: Queued;
  readonly where: Readonly<SQLWrapper>;
}

function insertedJobs(db: Database, { from, subject, queued, where }: Readonly<Opening>) {
  return db
    .insert(jobs)
    .select(
      db
        .select(queuedRow(subject, queued))
        .from(from)
        .where(sql`${where}`),
    )
    .onConflictDoNothing()
    .returning({ id: jobs.id });
}

export function openingItemJob(
  db: Database,
  { now, where, ...fields }: Readonly<ItemOpening & { now: number; where: Readonly<SQLWrapper> }>,
) {
  return insertedJobs(db, {
    from: items,
    subject: { itemId: items.id },
    queued: { ...fields, nextAttemptAt: now },
    where,
  });
}

export function openingTopicJob(
  db: Database,
  {
    kind,
    now,
    where,
  }: Readonly<{ kind: JobKindAbout<"topic">; now: number; where: Readonly<SQLWrapper> }>,
) {
  return insertedJobs(db, {
    from: topics,
    subject: { topicId: topics.id },
    queued: { kind, nextAttemptAt: now },
    where,
  });
}

export function openingLibraryJob(
  db: Database,
  {
    kind,
    now,
    where,
  }: Readonly<{ kind: JobKindAbout<"library">; now: number; where: Readonly<SQLWrapper> }>,
) {
  return insertedJobs(db, {
    from: sql`(select 1)`,
    subject: {},
    queued: { kind, nextAttemptAt: now },
    where,
  });
}

const RUN_JOBS = {
  export: { run: exportRuns, column: jobs.exportId, subject: { exportId: exportRuns.id } },
  restore: { run: restoreRuns, column: jobs.restoreId, subject: { restoreId: restoreRuns.id } },
} as const;

export function jobsOfRun(kind: RunJobKind, runId: number): SQL {
  return sql`${RUN_JOBS[kind].column} = ${runId}`;
}

export function openingRunJob(db: Database, kind: RunJobKind, where: Readonly<SQLWrapper>) {
  const { run, subject } = RUN_JOBS[kind];

  return insertedJobs(db, {
    from: run,
    subject,
    queued: { kind, nextAttemptAt: Date.now() },
    where,
  });
}

export async function enqueueQuietly(
  ports: Pick<JobPorts, "jobs">,
  jobIds: ReadonlyArray<number>,
  delayMs: number,
): Promise<void> {
  if (jobIds.length === 0) return;

  await bestEffort({ event: "jobs-not-queued", fields: { jobIds: jobIds.join(",") } }, () =>
    ports.jobs.enqueue(jobIds, delayMs),
  );
}

export function enqueueRows(
  ports: Readonly<Pick<JobPorts, "jobs">>,
  rows: ReadonlyArray<Readonly<{ id: number }>>,
): Promise<void> {
  return enqueueQuietly(
    ports,
    rows.map(({ id }) => id),
    0,
  );
}

function sharingSubject(job: ClaimedRow): SQL | null {
  if ("itemId" in job) return eq(jobs.itemId, job.itemId);

  if ("topicId" in job) return eq(jobs.topicId, job.topicId);

  if ("exportId" in job) return eq(jobs.exportId, job.exportId);

  return "restoreId" in job ? eq(jobs.restoreId, job.restoreId) : null;
}

export function openJobsWhere(db: Database, which: SQL | undefined) {
  return db.select({ id: jobs.id }).from(jobs).where(and(which, jobOpen()));
}

export function openItemJob(db: Database, kind: JobKindAbout<"item">, itemId: number) {
  return openJobsWhere(db, and(eq(jobs.itemId, itemId), eq(jobs.kind, kind))).limit(1);
}

export function openItemJobs(db: Database, itemId: Readonly<SQLWrapper>) {
  return openJobsWhere(db, sql`${jobs.itemId} = ${itemId}`);
}

async function enqueueOpen(
  ports: JobPorts,
  which: SQL,
  of: Readonly<Record<string, number>>,
): Promise<void> {
  await bestEffort({ event: "jobs-not-queued", fields: of }, async () => {
    await enqueueRows(ports, await openJobsWhere(ports.db, which));
  });
}

export function openSubjectJobs(db: Database, job: ClaimedRow) {
  const sharing = sharingSubject(job);

  return sharing === null ? [] : [openJobsWhere(db, sharing)];
}

export async function enqueueSubjectJobs(ports: JobPorts, job: ClaimedRow): Promise<void> {
  const sharing = sharingSubject(job);

  if (sharing !== null) await enqueueOpen(ports, sharing, { jobId: job.id });
}

export function enqueueItemJobs(ports: JobPorts, itemId: number): Promise<void> {
  return enqueueOpen(ports, eq(jobs.itemId, itemId), { itemId });
}
