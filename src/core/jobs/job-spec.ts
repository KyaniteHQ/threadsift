import { sql } from "drizzle-orm";
import type { SQLWrapper } from "drizzle-orm";
import type { SQLiteColumn } from "drizzle-orm/sqlite-core";

import type { JobKind, JobKindAbout } from "../contract/job-contract.ts";
import type { Database } from "../kernel/database.ts";
import type {
  ClaimOf,
  ClaimedItemJob,
  ClaimedRow,
  Closing,
  JobClosing,
  JobOutcome,
  JobPorts,
  JobWrites,
} from "./job-outcome.ts";

export interface InputColumn {
  readonly key: SQLiteColumn;
  readonly value: SQLiteColumn;
}

export interface InputFact {
  readonly key: SQLiteColumn;
  readonly version: SQLiteColumn;
  readonly supplied?: InputColumn;
}

interface Declaration<Kind extends JobKind> {
  readonly deadlineMs: number;
  readonly attempt: (ports: JobPorts, job: ClaimOf<Kind>) => Promise<JobOutcome>;
  readonly exhausted?: (db: Database, job: ClaimOf<Kind>) => JobWrites;
  readonly closing?: (db: Database, job: ClaimOf<Kind>, how: Closing) => JobWrites;
  readonly afterClosed?: (ports: JobPorts, job: ClaimOf<Kind>, closed: boolean) => Promise<void>;
}

interface ItemGates {
  readonly blockedBy?: ReadonlyArray<JobKindAbout<"item">>;
  readonly input?: InputFact;
}

export interface JobSpec<Kind extends JobKind = JobKind> extends JobClosing {
  readonly kind: Kind;
  readonly deadlineMs: number;
  readonly blockedBy: ReadonlyArray<JobKind>;
  readonly input?: InputFact | undefined;
  readonly attempt: (ports: JobPorts, job: ClaimedRow) => Promise<JobOutcome>;
  readonly exhausted?: ((db: Database, job: ClaimedRow) => JobWrites) | undefined;
  readonly inputCurrent?: ((job: ClaimedRow) => SQLWrapper) | undefined;
}

export type Specs = { readonly [Kind in JobKind]: JobSpec<Kind> };

function isOfKind<Kind extends JobKind>(kind: Kind, job: ClaimedRow): job is ClaimOf<Kind> {
  return job.kind === kind;
}

function claimOf<Kind extends JobKind>(kind: Kind, job: ClaimedRow): ClaimOf<Kind> {
  if (!isOfKind(kind, job)) {
    throw new Error(`Job ${String(job.id)} of kind ${job.kind} is not a ${kind} job`);
  }

  return job;
}

function inputHolds(input: Readonly<InputFact>, job: ClaimedItemJob) {
  return sql`exists (select 1 from ${input.key.table} where ${input.key} = ${job.itemId} and ${input.version} is ${job.attemptGeneration})`;
}

export function defineJob<Kind extends JobKind>(
  kind: Kind,
  { deadlineMs, attempt, exhausted, closing, afterClosed }: Declaration<Kind>,
): JobSpec<Kind> {
  return {
    kind,
    deadlineMs,
    blockedBy: [],
    attempt: (ports, job) => attempt(ports, claimOf(kind, job)),
    exhausted: exhausted === undefined ? undefined : (db, job) => exhausted(db, claimOf(kind, job)),
    closing:
      closing === undefined ? undefined : (db, job, how) => closing(db, claimOf(kind, job), how),
    afterClosed:
      afterClosed === undefined
        ? undefined
        : (ports, job, closed) => afterClosed(ports, claimOf(kind, job), closed),
  };
}

export function defineItemJob<Kind extends JobKindAbout<"item">>(
  kind: Kind,
  { blockedBy = [], input, ...declaration }: Declaration<Kind> & ItemGates,
): JobSpec<Kind> {
  return {
    ...defineJob(kind, declaration),
    blockedBy,
    input,
    inputCurrent: input === undefined ? undefined : (job) => inputHolds(input, claimOf(kind, job)),
  };
}
