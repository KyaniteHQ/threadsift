import { sql } from "drizzle-orm";
import type { SQLWrapper } from "drizzle-orm";

import { failedAiTask } from "../../../core/ai-tasks/ai-task-lifecycle.ts";
import { retriesAi } from "../../../core/contract/ai-contract.ts";
import type { AiRefused } from "../../../core/contract/ai-contract.ts";
import { CALLER_DIGEST_READY } from "../../../core/digest-state/digest-waiting.ts";
import type {
  JobCurrency,
  JobOutcome,
  JobWrites,
  SettledOutcome,
} from "../../../core/jobs/job-outcome.ts";
import { isLastAttempt, retryAfterDue } from "../../../core/jobs/job-retry.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { evenIfOvertaken, insertGuard } from "../../../core/kernel/guards.ts";
import type { JobRow } from "../../../core/schema/schema.ts";

interface Guarded {
  readonly taskId?: number | null;
  readonly writes?: JobWrites;
  readonly cleanup?: JobWrites;
}

export type GuardedOutcome = SettledOutcome & { readonly currency: JobCurrency };

export interface Stored<Result = never> {
  readonly writes: JobWrites;
  readonly also?: SQLWrapper | undefined;
  readonly result?: Result | undefined;
  readonly continuation?: JobWrites | undefined;
  readonly settle?: ((outcome: GuardedOutcome) => JobOutcome | Promise<JobOutcome>) | undefined;
}

function currency(
  db: Database,
  current: Readonly<SQLWrapper>,
  taskId: number | null,
  alsoOnDiscard: ReturnType<JobCurrency["discard"]> = [],
): JobCurrency {
  return {
    current: async () => {
      const [row] = await db.select({ current: sql<number>`${current}` }).from(sql`(select 1)`);

      return row?.current === 1;
    },
    discard: (cause) => [
      ...(taskId === null
        ? []
        : [
            evenIfOvertaken(
              failedAiTask(db, taskId, {
                reason: cause === "error" ? "unreachable" : cause,
                status: null,
              }),
            ),
          ]),
      ...alsoOnDiscard,
    ],
  };
}

export function guardedOutcome(
  db: Database,
  current: Readonly<SQLWrapper>,
  { taskId = null, writes = [], cleanup = [] }: Readonly<Guarded> = {},
): GuardedOutcome {
  return {
    currency: currency(db, current, taskId, cleanup),
    writes: [insertGuard(db, current, "outcome"), ...writes, ...cleanup],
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

  const outcome =
    stored.continuation === undefined ? guarded : { ...guarded, continuation: stored.continuation };

  return stored.settle === undefined ? outcome : stored.settle(outcome);
}

export function lostOutcome(
  db: Database,
  guarded: Readonly<Pick<Guarded, "taskId" | "cleanup">> = {},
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
    cleanup = [],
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
  const outcome = guardedOutcome(db, current, { taskId, writes, cleanup });
  const waitUntil = retriable ? retryAfterDue(job.attempts, result.retryAt, Date.now()) : null;

  if (waitUntil !== null) {
    return {
      deferredUntil: waitUntil,
      wait: null,
      countsAttempt: false,
      readyWhen: CALLER_DIGEST_READY,
    };
  }

  if (retriable && !isLastAttempt(job.attempts)) {
    if (!(await outcome.currency.current())) return lostOutcome(db, { taskId, cleanup });

    throw new Error(`${label} ${result.reason}`);
  }

  return { ...outcome, failedAttempt: retriable };
}
