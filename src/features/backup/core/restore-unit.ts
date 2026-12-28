import { and, eq, exists, sql } from "drizzle-orm";
import type { SQLWrapper } from "drizzle-orm";

import type { ElapsedDeadline } from "../../../core/contract/deadline.ts";
import type { JobOutcome, JobWrites, SettledOutcome } from "../../../core/jobs/job-outcome.ts";
import { openingRunJob } from "../../../core/jobs/job-rows.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { insertGuard } from "../../../core/kernel/guards.ts";
import { inArray } from "../../../core/kernel/sql-expressions.ts";
import { sequence, statementsOf, written } from "../../../core/library-hold/change.ts";
import { restoreChanges, restoreRuns } from "../../../core/schema/schema.ts";
import type { RestoreRow } from "../../../core/schema/schema.ts";
import { wholeLibraryStale } from "../../vault/core/vault-library.ts";
import { restoreEnded, restoreStepped } from "./restore-lifecycle.ts";
import type { Ending, RunProgress } from "./restore-lifecycle.ts";
import { selectedParts } from "./restore-manifest.ts";
import { restoreById } from "./restore-state.ts";

const FENCE_MS = 2000;

const HOLDS_IN_A_GUARD = 6;

function mirrorAfter(db: Database, ending: Ending["move"]) {
  return ending === "refuse" ? [] : wholeLibraryStale(db);
}

export type UnitFence = (step: string) => Promise<void>;

export function working(run: Readonly<Pick<RestoreRow, "state">> | null): boolean {
  return run?.state === "running" || run?.state === "cancelling";
}

function refused(reason: string, step: string): Error {
  return new Error(`${reason} before ${step}`);
}

export function unitFence(
  db: Database,
  run: Readonly<RestoreRow>,
  deadline: Readonly<ElapsedDeadline>,
): UnitFence {
  let seenAt = deadline.startedAt;

  return async (step) => {
    if (deadline.passed()) throw refused("The unit reached its deadline", step);

    const sentAt = performance.now();
    const since = sentAt - seenAt;

    if (since < 0) throw refused("The elapsed clock went back", step);

    if (since < FENCE_MS) return;

    const current = await restoreById(db, run.id);
    const took = performance.now() - sentAt;

    if (took < 0 || took >= FENCE_MS) throw refused("The read of the Restore came too late", step);

    if (!working(current) || current?.phase !== run.phase || current.cursor !== run.cursor) {
      throw refused("The Restore moved on", step);
    }

    if (deadline.passed()) throw refused("The unit reached its deadline", step);

    seenAt = Math.max(seenAt, sentAt);
  };
}

export function openingRestoreJob(db: Database, scope: Readonly<SQLWrapper>) {
  return openingRunJob(db, "restore", scope);
}

function stillAt(db: Database, run: Readonly<RestoreRow>) {
  return exists(
    db
      .select({ one: sql`1` })
      .from(restoreRuns)
      .where(
        and(
          eq(restoreRuns.id, run.id),
          inArray(restoreRuns.state, ["running", "cancelling"]),
          eq(restoreRuns.phase, run.phase),
          eq(restoreRuns.cursor, run.cursor),
        ),
      ),
  );
}

function continuation(db: Database, run: Readonly<RestoreRow>) {
  return [openingRestoreJob(db, eq(restoreRuns.id, run.id))];
}

function precondition(db: Database, run: Readonly<RestoreRow>) {
  return {
    holds: stillAt(db, run),
    rebuild: () => Promise.resolve({ writes: [] }),
  };
}

export function steppedUnit(
  db: Database,
  run: Readonly<RestoreRow>,
  progress: RunProgress,
  before: JobWrites = [],
): SettledOutcome {
  return {
    writes: [...before, restoreStepped(db, run, progress)],
    precondition: precondition(db, run),
    continuation: continuation(db, run),
  };
}

export function endedUnit(
  db: Database,
  run: Readonly<RestoreRow>,
  ending: Ending,
  after: JobWrites = [],
): JobOutcome {
  return {
    writes: statementsOf(
      sequence({
        holdReleased: written([restoreEnded(db, run, ending)]),
        after: written(after),
        changes: written([db.delete(restoreChanges)]),
        mirror: written(mirrorAfter(db, ending.move)),
      }),
    ),
    precondition: precondition(db, run),
    files: { written: [], superseded: Array.from(selectedParts(run).values()) },
  };
}

export function snapshotted(
  ports: Readonly<{ db: Database }>,
  run: Readonly<RestoreRow>,
  outcome: SettledOutcome,
  holds: ReadonlyArray<Readonly<SQLWrapper>>,
  redo: (current: Readonly<RestoreRow>) => Promise<SettledOutcome>,
): SettledOutcome {
  const { db } = ports;
  const first = holds.slice(0, HOLDS_IN_A_GUARD);
  const later = Array.from(
    { length: Math.ceil((holds.length - first.length) / HOLDS_IN_A_GUARD) },
    (_, at) => holds.slice((at + 1) * HOLDS_IN_A_GUARD, (at + 2) * HOLDS_IN_A_GUARD),
  );

  return {
    ...outcome,
    writes: [
      ...later.map((group) => insertGuard(db, sql.join([...group], sql` and `))),
      ...outcome.writes,
    ],
    precondition: {
      holds: sql.join([precondition(db, run).holds, ...first], sql` and `),
      rebuild: async () => {
        const current = await restoreById(db, run.id);

        return working(current) && current?.phase === run.phase && current.cursor === run.cursor
          ? redo(current)
          : { writes: [] };
      },
    },
  };
}
