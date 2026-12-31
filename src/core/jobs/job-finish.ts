import { and, eq } from "drizzle-orm";
import type { SQLWrapper } from "drizzle-orm";

import type { WaitReason } from "../contract/job-contract.ts";
import { resultsOf } from "../kernel/batch-results.ts";
import type { Database } from "../kernel/database.ts";
import {
  bestEffort,
  databaseCodeOf,
  logFailure,
  readOrAssume,
  report,
} from "../kernel/failure-log.ts";
import { guardHolds, guardedResults } from "../kernel/guards.ts";
import { jobs } from "../schema/schema.ts";
import type { JobClaim, JobRow } from "../schema/schema.ts";
import { deleteQuietly } from "../stored-files/file-removal.ts";
import { closeJob, discardTask } from "./job-close.ts";
import { NO_FILES } from "./job-outcome.ts";
import type {
  ClaimedRow,
  JobClosing,
  JobFiles,
  JobOutcome,
  JobPorts,
  DeferredOutcome,
  JobWrites,
  Precondition,
  SettledOutcome,
} from "./job-outcome.ts";
import { isSpent, nextStaleRequeues, staleDelayMs } from "./job-retry.ts";
import {
  enqueueQuietly,
  enqueueRows,
  enqueueSubjectJobs,
  holding,
  openSubjectJobs,
  openingAgain,
  timesGivenUp,
} from "./job-rows.ts";
import type { OpenedJobs } from "./job-rows.ts";
import type { JobSpec } from "./job-spec.ts";
import { deferredDue } from "./job-waiting.ts";

function whileHolding(job: JobClaim, also?: Readonly<SQLWrapper>): Readonly<SQLWrapper> {
  return and(holding(job), also) ?? holding(job);
}

async function closed(
  db: Database,
  job: Readonly<ClaimedRow>,
  condition: Readonly<SQLWrapper>,
  writes: JobWrites,
): Promise<OpenedJobs | null> {
  const opened = openSubjectJobs(db, job);
  const all = [...writes, opened];
  const results = await guardedResults(db, condition, all);

  if (results === null) return null;

  const resultOf = resultsOf(all, results);

  return resultOf(opened);
}

function logClaimLost(job: Readonly<Pick<JobRow, "id" | "attempts">>): void {
  report("job-claim-lost", { jobId: job.id, attempt: job.attempts });
}

function logGivenUp(
  { id: jobId, kind, attempts: before }: Readonly<ClaimedRow>,
  attempts: number,
  laterMs?: number,
): void {
  report("job-gave-up", {
    jobId,
    kind,
    attempts,
    last: attempts === before ? "died" : "failed",
    ...(laterMs === undefined ? null : { againInMs: laterMs }),
  });
}

async function finish(
  ports: JobPorts,
  job: Readonly<ClaimedRow>,
  {
    writes,
    attempts,
    files = NO_FILES,
    precondition,
    continuation = [],
    closing,
  }: Readonly<{
    writes: JobWrites;
    attempts: number;
    files?: JobFiles | undefined;
    precondition?: Readonly<Precondition> | undefined;
    continuation?: JobWrites | undefined;
    closing: JobClosing;
  }>,
): Promise<"done" | "lost" | Readonly<Precondition>> {
  const { db } = ports;

  const opened = await closed(db, job, whileHolding(job, precondition?.holds), [
    ...writes,
    ...closeJob(db, job, attempts),
    ...(closing.closing?.(db, job, { kind: "closed" }) ?? []),
    ...continuation,
  ]);

  if (opened === null && precondition !== undefined && (await guardHolds(db, holding(job)))) {
    return precondition;
  }

  if (opened !== null && isSpent(attempts)) logGivenUp(job, attempts);

  await afterClose(ports, job, opened, files);

  return opened === null ? "lost" : "done";
}

async function afterClose(
  ports: JobPorts,
  job: Readonly<ClaimedRow>,
  opened: OpenedJobs | null,
  files: JobFiles,
): Promise<void> {
  const wrote = opened !== null;

  await (wrote ? enqueueRows(ports, opened) : enqueueSubjectJobs(ports, job));

  await deleteQuietly(ports, wrote ? files.superseded : files.written);

  if (!wrote) logClaimLost(job);
}

export async function exhaust(
  ports: JobPorts,
  job: Readonly<ClaimedRow>,
  spec: Readonly<Pick<JobSpec, "exhausted" | "inputCurrent" | "closing" | "laterMs">>,
  attempts: number,
): Promise<void> {
  const { db } = ports;
  const sameInput = spec.inputCurrent?.(job);
  const laterMs =
    spec.laterMs !== undefined && (await timesGivenUp(db, job)) === 0 ? spec.laterMs : undefined;

  const opened = await closed(db, job, whileHolding(job, sameInput), [
    ...(laterMs === undefined ? (spec.exhausted?.(db, job) ?? []) : []),
    ...closeJob(db, job, attempts),
    ...(laterMs === undefined ? [] : [openingAgain(db, job, Date.now() + laterMs)]),
    ...(spec.closing?.(db, job, { kind: "closed" }) ?? []),
  ]);

  if (opened === null && sameInput !== undefined && (await guardHolds(db, holding(job)))) {
    await queueLater(ports, job, {
      until: Date.now(),
      attempts: job.attempts,
      closing: spec,
    });

    return;
  }

  if (opened !== null) logGivenUp(job, attempts, laterMs);

  await afterClose(ports, job, opened, NO_FILES);
}

export async function queueLater(
  ports: JobPorts,
  job: Readonly<ClaimedRow>,
  {
    until,
    attempts,
    staleRequeues = 0,
    wait = null,
    early,
    writes = [],
    closing,
  }: Readonly<{
    until: number;
    attempts: number;
    staleRequeues?: number;
    wait?: WaitReason | null;
    early?: Readonly<Pick<DeferredOutcome, "unlessOpen" | "readyWhen">> | undefined;
    writes?: JobWrites | undefined;
    closing: JobClosing;
  }>,
): Promise<void> {
  const due = ports.db.select({ at: jobs.nextAttemptAt }).from(jobs).where(eq(jobs.id, job.id));
  const all = [
    ...writes,
    ports.db
      .update(jobs)
      .set({
        state: "queued",
        attempts,
        staleRequeues,
        nextAttemptAt: deferredDue(until, early),
        claimExpires: null,
        waitReason: wait,
      })
      .where(eq(jobs.id, job.id)),
    ...(closing.closing?.(ports.db, job, { kind: "deferred", wait }) ?? []),
    due,
  ];
  const results = await guardedResults(ports.db, holding(job), all);

  if (results === null) {
    logClaimLost(job);

    return;
  }

  const [saved] = resultsOf(all, results)(due);

  await enqueueQuietly(ports, [job.id], Math.max(0, (saved?.at ?? until) - Date.now()));
}

async function writeOutcome(
  ports: JobPorts,
  job: Readonly<ClaimedRow>,
  outcome: SettledOutcome,
  closing: JobClosing,
): Promise<"done" | "lost" | "stale"> {
  let result: Awaited<ReturnType<typeof finish>>;

  try {
    result = await finish(ports, job, {
      writes: outcome.writes,
      attempts: job.attempts + (outcome.failedAttempt === true ? 1 : 0),
      files: outcome.files,
      precondition: outcome.precondition,
      continuation: outcome.continuation,
      closing,
    });
  } catch (error) {
    const state = await readOrAssume(
      true,
      { event: "job-currency-read-failed", fields: { jobId: job.id, kind: job.kind } },
      async () => (await outcome.currency?.current()) ?? true,
    );

    if (state) throw error;

    logFailure("job-write-refused-as-stale", { jobId: job.id, kind: job.kind }, error);

    return "stale";
  }

  if (result === "done" || result === "lost") return result;

  return writeOutcome(ports, job, await result.rebuild(), closing);
}

async function applySettled(
  ports: JobPorts,
  job: Readonly<ClaimedRow>,
  outcome: SettledOutcome,
  closing: JobClosing,
): Promise<void> {
  let result: Awaited<ReturnType<typeof writeOutcome>>;

  try {
    result = await writeOutcome(ports, job, outcome, closing);
  } catch (error) {
    logFailure(
      "job-write-failed",
      { jobId: job.id, kind: job.kind, databaseCode: databaseCodeOf(error) },
      error,
    );
    await bestEffort(
      { event: "job-task-not-discarded", fields: { jobId: job.id, kind: job.kind } },
      () => discardTask(ports.db, outcome.currency, "error"),
    );
    throw error;
  }

  switch (result) {
    case "done":
      break;
    case "lost":
      await discardTask(ports.db, outcome.currency, "lease-lost");
      break;
    case "stale": {
      await discardTask(ports.db, outcome.currency, "stale");
      await queueLater(ports, job, {
        until: Date.now() + staleDelayMs(job.staleRequeues),
        attempts: job.attempts,
        staleRequeues: nextStaleRequeues(job.staleRequeues),
        closing,
      });
      break;
    }

    default: {
      const exhaustive: never = result;
      throw new Error(exhaustive);
    }
  }
}

export async function applyOutcome(
  ports: JobPorts,
  job: Readonly<ClaimedRow>,
  outcome: JobOutcome,
  closing: JobClosing,
): Promise<void> {
  if ("deferredUntil" in outcome) {
    await queueLater(ports, job, {
      until: outcome.deferredUntil,
      attempts: job.attempts + (outcome.countsAttempt ? 1 : 0),
      staleRequeues: job.staleRequeues,
      wait: outcome.wait,
      early: outcome,
      writes: outcome.writes,
      closing,
    });

    return;
  }

  await applySettled(ports, job, outcome, closing);
}
