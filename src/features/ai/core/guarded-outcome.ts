import { sql } from "drizzle-orm";
import type { SQLWrapper } from "drizzle-orm";

import { failedAiTask } from "../../../core/ai-tasks/ai-task-lifecycle.ts";
import { retriesAi } from "../../../core/contract/ai-contract.ts";
import type { AiRefused } from "../../../core/contract/ai-contract.ts";
import type {
  JobCurrency,
  JobOutcome,
  JobWrites,
  SettledOutcome,
} from "../../../core/jobs/job-outcome.ts";
import { isLastAttempt } from "../../../core/jobs/job-retry.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { evenIfOvertaken, guardHolds, insertGuard } from "../../../core/kernel/guards.ts";
import type { JobRow } from "../../../core/schema/schema.ts";

interface Guarded {
  readonly taskId?: number | null;
  readonly writes?: JobWrites;
}

export type GuardedOutcome = SettledOutcome & { readonly currency: JobCurrency };

export interface Stored<Result = never> {
  readonly writes: JobWrites;
  readonly also?: SQLWrapper | undefined;
  readonly result?: Result | undefined;
  readonly settle?: ((outcome: GuardedOutcome) => JobOutcome | Promise<JobOutcome>) | undefined;
}

function currency(db: Database, current: Readonly<SQLWrapper>, taskId: number | null): JobCurrency {
  return {
    current: () => guardHolds(db, current),
    discard: (cause) =>
      taskId === null
        ? []
        : [
            evenIfOvertaken(
              failedAiTask(db, taskId, {
                reason: cause === "error" ? "unreachable" : cause,
                status: null,
              }),
            ),
          ],
  };
}

export function guardedOutcome(
  db: Database,
  current: Readonly<SQLWrapper>,
  { taskId = null, writes = [] }: Readonly<Guarded> = {},
): GuardedOutcome {
  return {
    currency: currency(db, current, taskId),
    writes: [insertGuard(db, current, "outcome"), ...writes],
  };
}

export function storedOutcome<Result>(
  db: Database,
  stored: Readonly<Stored<Result>>,
  {
    current,
    taskId = null,
    closing,
  }: Readonly<{
    current: Readonly<SQLWrapper>;
    taskId?: number | null;
    closing: JobWrites;
  }>,
): JobOutcome | Promise<JobOutcome> {
  const guard = stored.also === undefined ? current : sql`${current} and ${stored.also}`;
  const guarded = guardedOutcome(db, guard, { taskId, writes: [...stored.writes, ...closing] });

  return stored.settle === undefined ? guarded : stored.settle(guarded);
}

export function lostOutcome(
  db: Database,
  guarded: Readonly<Pick<Guarded, "taskId">> = {},
): GuardedOutcome {
  return guardedOutcome(db, sql`0`, guarded);
}

export function lostClaim(db: Database): JobOutcome {
  return { writes: [insertGuard(db, sql`0`, "outcome")] };
}

export async function refusalOutcome(
  db: Database,
  job: Readonly<Pick<JobRow, "attempts">>,
  {
    result,
    current,
    label,
    writes = [],
  }: Readonly<
    Guarded & {
      result: Readonly<AiRefused & { readonly taskId: number | null }>;
      current: Readonly<SQLWrapper>;
      label: string;
    }
  >,
): Promise<JobOutcome> {
  const retriable = retriesAi(result);
  const { taskId } = result;
  const outcome = guardedOutcome(db, current, { taskId, writes });

  if (retriable && !isLastAttempt(job.attempts)) {
    if (!(await outcome.currency.current())) return lostOutcome(db, { taskId });

    throw new Error(`${label} ${result.reason}`);
  }

  return { ...outcome, failedAttempt: retriable };
}
