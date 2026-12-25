import { and, eq, inArray } from "drizzle-orm";

import { elapsedDeadline } from "../../../core/contract/deadline.ts";
import type { ElapsedDeadline } from "../../../core/contract/deadline.ts";
import {
  RESTORE_JOB_MS,
  RESTORE_UNIT_DEADLINE_MS,
} from "../../../core/contract/restore-contract.ts";
import type {
  ClaimOf,
  JobOutcome,
  JobPorts,
  SettledOutcome,
} from "../../../core/jobs/job-outcome.ts";
import { holding } from "../../../core/jobs/job-rows.ts";
import { defineJob } from "../../../core/jobs/job-spec.ts";
import { resultsOf } from "../../../core/kernel/batch-results.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { guardedResults } from "../../../core/kernel/guards.ts";
import { restoreRuns } from "../../../core/schema/schema.ts";
import type { RestoreRow } from "../../../core/schema/schema.ts";
import { migrationRead } from "./export-format.ts";
import { openedZip } from "./restore-check-unit.ts";
import type { OpenedZip } from "./restore-check-unit.ts";
import { phaseUnit } from "./restore-phase.ts";
import { startedByOlderVersion } from "./restore-state.ts";
import { openingRestoreJob, unitFence, working } from "./restore-unit.ts";

type RestoreJob = ClaimOf<"restore">;

interface Standing {
  readonly run: RestoreRow | null;
  readonly migration: string | null;
  readonly deadline: ElapsedDeadline;
}

interface Turn {
  readonly ports: JobPorts;
  readonly job: RestoreJob;
  readonly began: number;
  readonly zipOf: (run: Readonly<RestoreRow>) => OpenedZip;
}

function standingReads(db: Database, restoreId: number) {
  return [
    db.select().from(restoreRuns).where(eq(restoreRuns.id, restoreId)),
    migrationRead(db),
  ] as const;
}

type StandingRows = readonly [
  runs: ReadonlyArray<RestoreRow>,
  migrations: ReadonlyArray<{ readonly name: string | null }>,
];

function standingOf([runs, migrations]: StandingRows, deadline: ElapsedDeadline): Standing {
  return { run: runs[0] ?? null, migration: migrations[0]?.name ?? null, deadline };
}

function hasTime({ began }: Turn): boolean {
  return performance.now() - began < RESTORE_JOB_MS;
}

function goesOn(turn: Turn, outcome: JobOutcome): outcome is SettledOutcome {
  return (
    turn.job.attempts === 0 &&
    !("deferredUntil" in outcome) &&
    (outcome.continuation?.length ?? 0) > 0 &&
    hasTime(turn)
  );
}

async function savedUnit(
  { ports: { db }, job }: Turn,
  { writes, precondition }: SettledOutcome,
): Promise<Standing | null> {
  const deadline = elapsedDeadline(RESTORE_UNIT_DEADLINE_MS);
  const reads = standingReads(db, job.restoreId);
  const saved = [...writes, ...reads];
  const results = await guardedResults(
    db,
    and(holding(job), precondition?.holds) ?? holding(job),
    saved,
  );

  if (results === null) return null;

  const resultOf = resultsOf(saved, results);

  return standingOf([resultOf(reads[0]), resultOf(reads[1])], deadline);
}

function handedOver({ ports: { db }, job }: Turn): SettledOutcome {
  return {
    writes: [],
    continuation: [
      openingRestoreJob(
        db,
        and(
          eq(restoreRuns.id, job.restoreId),
          inArray(restoreRuns.state, ["running", "cancelling"]),
        ) ?? eq(restoreRuns.id, job.restoreId),
      ),
    ],
  };
}

async function unitsFrom(turn: Turn, standing: Standing): Promise<JobOutcome> {
  const { ports } = turn;
  const { run, migration, deadline } = standing;

  if (run === null || !working(run) || startedByOlderVersion(run)) return { writes: [] };

  const outcome = await phaseUnit(ports, run, {
    zip: turn.zipOf(run),
    migration,
    fence: unitFence(ports.db, run, deadline),
  });

  if (!goesOn(turn, outcome)) return outcome;

  const next = await savedUnit(turn, outcome);

  if (next === null) return outcome;

  return hasTime(turn) ? unitsFrom(turn, next) : handedOver(turn);
}

async function attemptUnits(ports: JobPorts, job: RestoreJob): Promise<JobOutcome> {
  const deadline = elapsedDeadline(RESTORE_UNIT_DEADLINE_MS);
  let zip: OpenedZip | undefined;
  const turn: Turn = {
    ports,
    job,
    began: deadline.startedAt,
    zipOf: (run) => (zip ??= openedZip(ports, run)),
  };
  const rows = await ports.db.batch(standingReads(ports.db, job.restoreId));

  return unitsFrom(turn, standingOf(rows, deadline));
}

export const restoreHandler = defineJob("restore", {
  deadlineMs: RESTORE_UNIT_DEADLINE_MS,
  attempt: attemptUnits,
  exhausted: (db, { restoreId }) => [
    db
      .update(restoreRuns)
      .set({ state: "paused", updatedAt: Date.now() })
      .where(and(eq(restoreRuns.id, restoreId), eq(restoreRuns.state, "running"))),
    db
      .update(restoreRuns)
      .set({ state: "cancel-failed", updatedAt: Date.now() })
      .where(and(eq(restoreRuns.id, restoreId), eq(restoreRuns.state, "cancelling"))),
  ],
});
