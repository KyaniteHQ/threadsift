import { and, asc, eq, getColumnTable, getTableColumns, lt, lte, not, or, sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import { unionAll } from "drizzle-orm/sqlite-core";

import { CLAIM_MARGIN_MS, JOB_KINDS, jobKindsAbout } from "../contract/job-contract.ts";
import type { JobKind } from "../contract/job-contract.ts";
import type { Database } from "../kernel/database.ts";
import { logFailure, report } from "../kernel/failure-log.ts";
import { inArray, among } from "../kernel/sql-expressions.ts";
import { heldOff, holdsNoRestore } from "../library-hold/restore-hold.ts";
import { jobIs } from "../schema/job-tables.ts";
import { items, jobs } from "../schema/schema.ts";
import type { ItemRow } from "../schema/schema.ts";
import { applyOutcome, exhaust, queueLater } from "./job-finish.ts";
import { claimedRow } from "./job-outcome.ts";
import type { ClaimedRow, JobPorts } from "./job-outcome.ts";
import { isSpent, retryDelayMs } from "./job-retry.ts";
import { ATTEMPT_FILES, hasOpenJobOf } from "./job-rows.ts";
import type { InputColumn, InputFact, JobSpec, Specs } from "./job-spec.ts";

function caseOnKind(whens: ReadonlyArray<SQL>): SQL {
  return sql`case ${jobs.kind} ${sql.join([...whens], sql` `)} end`;
}

function inputValue({ key, value }: Readonly<InputColumn>): SQL {
  return sql`(select ${value} from ${getColumnTable(value)} where ${key} = ${jobs.itemId})`;
}

function inputCase(specs: Specs, pick: (input: Readonly<InputFact>) => InputColumn | undefined) {
  const whens = JOB_KINDS.flatMap((kind) => {
    const { input } = specs[kind];
    const column = input === undefined ? undefined : pick(input);

    return column === undefined ? [] : [sql`when ${kind} then ${inputValue(column)}`];
  });

  return whens.length === 0 ? sql`null` : caseOnKind(whens);
}

interface Fragments {
  readonly leaseMs: SQL;
  readonly inputVersion: SQL;
  readonly suppliedInput: SQL;
}

function fragmentsOf(specs: Specs): Fragments {
  return {
    leaseMs: caseOnKind(
      JOB_KINDS.map((kind) => sql`when ${kind} then ${specs[kind].deadlineMs + CLAIM_MARGIN_MS}`),
    ),
    inputVersion: inputCase(specs, ({ key, version }) => ({ key, value: version })),
    suppliedInput: inputCase(specs, ({ supplied }) => supplied),
  };
}

const RUN_JOB_KINDS = [...jobKindsAbout("export"), ...jobKindsAbout("restore")];

function waited(now: number) {
  return and(jobIs("queued"), lte(jobs.nextAttemptAt, now));
}

function expired(now: number) {
  return and(jobIs("running"), lt(jobs.claimExpires, now));
}

function isFree(specs: Specs, db: Database) {
  const blocked = JOB_KINDS.filter((kind) => specs[kind].blockedBy.length > 0);

  return and(
    or(among(jobs.kind, RUN_JOB_KINDS), holdsNoRestore(db)),
    or(
      not(among(jobs.kind, blocked)),
      ...blocked.map((kind) =>
        and(eq(jobs.kind, kind), not(hasOpenJobOf(specs[kind].blockedBy, sql`${jobs.itemId}`))),
      ),
    ),
  );
}

function dueIds(
  specs: Specs,
  db: Database,
  now: number,
  limit: number,
  without: ReadonlyArray<JobKind> = [],
) {
  const wanted = without.length === 0 ? undefined : not(among(jobs.kind, without));
  const first = (which: SQL | undefined) =>
    db
      .select({ id: jobs.id, nextAttemptAt: jobs.nextAttemptAt })
      .from(jobs)
      .where(and(which, wanted, isFree(specs, db)))
      .orderBy(asc(jobs.nextAttemptAt), asc(jobs.id))
      .limit(limit);
  const queued = db.select().from(first(waited(now)).as("queued"));
  const abandoned = db.select().from(first(expired(now)).as("abandoned"));
  const due = unionAll(queued, abandoned).as("due");

  return db
    .select({ id: due.id })
    .from(due)
    .orderBy(asc(due.nextAttemptAt), asc(due.id))
    .limit(limit);
}

async function claim(
  { leaseMs, inputVersion, suppliedInput }: Readonly<Fragments>,
  db: Database,
  which: (now: number) => SQL | undefined,
): Promise<ClaimedRow | null> {
  const now = Date.now();

  const [claimed] = await db
    .update(jobs)
    .set({
      state: "running",
      claims: sql`${jobs.claims} + 1`,
      claimExpires: sql`${now} + ${leaseMs}`,
      attempts: sql`case when ${jobs.attemptGeneration} <> ${inputVersion} or ${jobs.attemptSupplied} is not ${suppliedInput} then 0 else ${jobs.attempts} + (${jobIs("running")}) end`,
      attemptGeneration: inputVersion,
      attemptSupplied: suppliedInput,
      waitReason: null,
    })
    .where(which(now))
    .returning({
      ...getTableColumns(jobs),
      attemptKey: sql<string | null>`${ATTEMPT_FILES.postText}`,
      imagePrefix: sql<string | null>`${ATTEMPT_FILES.imagePrefix}`,
      linkSource: sql<
        ItemRow["source"] | null
      >`(select ${items}.source from ${items} where ${items}.id = ${jobs}.item_id)`,
      linkUrl: sql<
        string | null
      >`(select ${items}.original_url from ${items} where ${items}.id = ${jobs}.item_id)`,
    });

  return claimed === undefined ? null : claimedRow(claimed);
}

async function attempted(
  ports: JobPorts,
  job: Readonly<ClaimedRow>,
  spec: Readonly<JobSpec>,
): Promise<void> {
  if (isSpent(job.attempts)) {
    await exhaust(ports, job, spec, job.attempts);

    return;
  }

  try {
    await applyOutcome(ports, job, await spec.attempt(ports, job), spec);
  } catch (error) {
    if (heldOff(error)) {
      await queueLater(ports, job, {
        until: Date.now() + (retryDelayMs(0) ?? 0),
        attempts: job.attempts,
        closing: spec,
      });

      return;
    }

    logFailure(
      "job-attempt-failed",
      { jobId: job.id, kind: job.kind, attempt: job.attempts + 1 },
      error,
    );
    const delayMs = retryDelayMs(job.attempts);

    await (delayMs === undefined
      ? exhaust(ports, job, spec, job.attempts + 1)
      : queueLater(ports, job, {
          until: Date.now() + delayMs,
          attempts: job.attempts + 1,
          closing: spec,
        }));
  }
}

export function jobEngine(specs: Specs) {
  const fragments = fragmentsOf(specs);

  const claimNext = (db: Database, without: ReadonlyArray<JobKind> = []) =>
    claim(fragments, db, (now) => inArray(jobs.id, dueIds(specs, db, now, 1, without)));

  return {
    claimNext,
    claimDue: (db: Database, jobId?: number) =>
      jobId === undefined
        ? claimNext(db)
        : claim(fragments, db, (now) =>
            and(eq(jobs.id, jobId), or(waited(now), expired(now)), isFree(specs, db)),
          ),
    executeClaimed: (ports: JobPorts, job: Readonly<ClaimedRow>) =>
      attempted(ports, job, specs[job.kind]),
    dueIds: (db: Database, now: number, limit: number) => dueIds(specs, db, now, limit),
  };
}

export async function claimsAbandoned(db: Database): Promise<void> {
  const abandoned = await db
    .update(jobs)
    .set({ claimExpires: 0 })
    .where(jobIs("running"))
    .returning({ kind: jobs.kind });

  if (abandoned.length > 0) {
    report("jobs-cut-off", { kinds: abandoned.map(({ kind }) => kind) });
  }
}
