import { sql } from "drizzle-orm";
import type { SQLWrapper } from "drizzle-orm";

import type { ModelAi } from "../../../core/contract/ai-contract.ts";
import type { JobOutcome, JobPorts } from "../../../core/jobs/job-outcome.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { report } from "../../../core/kernel/failure-log.ts";
import { guardHolds } from "../../../core/kernel/guards.ts";
import { publishedOutcome } from "./ai-kind-publish.ts";
import type { AiJob, AiKindDeclaration } from "./ai-kind-types.ts";
import { settingsAsLoaded } from "./ai-settings-revision.ts";
import { runAiTask } from "./ai-tasks.ts";
import type { RefusedTask } from "./ai-tasks.ts";
import { lostClaim, refusalOutcome } from "./guarded-outcome.ts";

type Refused<Context, Result, Basis, Job extends AiJob> = Readonly<{
  declaration: Readonly<AiKindDeclaration<Context, Result, Basis, Job>>;
  job: Job;
  context: Context;
  asLoaded: Readonly<SQLWrapper>;
  result: Readonly<RefusedTask>;
}>;

async function refusedOutcome<Context, Result, Basis, Job extends AiJob>(
  db: Database,
  { declaration, job, context, asLoaded, result }: Refused<Context, Result, Basis, Job>,
) {
  const refusal = declaration.refused?.(db, context, result.reason);

  const outcome = await refusalOutcome(db, job, {
    result,
    current: sql`${declaration.current(context)} and ${asLoaded}`,
    label: declaration.label,
    writes: refusal?.writes ?? [],
  });

  if (refusal?.event !== undefined && !("deferredUntil" in outcome)) {
    report(refusal.event, { reason: result.reason });
  }

  return outcome;
}

function attemptedTask<Context, Result, Basis, Job extends AiJob>(
  ports: JobPorts,
  ai: ModelAi & Readonly<{ revision: number }>,
  job: Job,
  {
    declaration,
    prepared,
  }: Readonly<{
    declaration: Readonly<AiKindDeclaration<Context, Result, Basis, Job>>;
    prepared: Readonly<
      Extract<
        Awaited<ReturnType<AiKindDeclaration<Context, Result, Basis, Job>["prepare"]>>,
        { kind: "ask" }
      >
    >;
  }>,
) {
  return runAiTask(
    ports,
    ai,
    declaration.task(prepared.context),
    {
      text: prepared.input,
      inputRevision: prepared.inputRevision,
      maxOutputTokens: prepared.maxOutputTokens,
    },
    {
      job,
      revision: ai.revision,
      holds: declaration.holds(prepared.context),
    },
    null,
  );
}

function runAgain(): JobOutcome {
  return { deferredUntil: Date.now(), wait: null, countsAttempt: false, writes: [] };
}

export function modelAttempt<Context, Result, Basis, Job extends AiJob>(
  declaration: Readonly<AiKindDeclaration<Context, Result, Basis, Job>>,
) {
  return async (
    ports: JobPorts,
    job: Job,
    ai: ModelAi & Readonly<{ revision: number }>,
  ): Promise<JobOutcome> => {
    const prepared = await declaration.prepare(ports, job);

    if (prepared.kind === "settled") return prepared.outcome;

    const { context } = prepared;

    const result = await attemptedTask(ports, ai, job, { declaration, prepared });

    if (result.kind === "claim-lost") return lostClaim(ports.db);

    if (result.kind === "run-again") return runAgain();

    if (result.taskId !== null) prepared.started?.(result.taskId);

    if (result.kind !== "done") {
      const asLoaded = settingsAsLoaded(ai.revision);

      return (await guardHolds(ports.db, asLoaded))
        ? refusedOutcome(ports.db, { declaration, job, context, asLoaded, result })
        : runAgain();
    }

    return publishedOutcome(ports.db, declaration, {
      context,
      result: result.result,
      taskId: result.taskId,
      executor: "model",
      basis: prepared.basis,
    });
  };
}
