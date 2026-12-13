import type { AiRefused, ModelAi } from "../../../core/contract/ai-contract.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { report } from "../../../core/kernel/failure-log.ts";
import { lostClaim, refusalOutcome } from "../../../core/kernel/guarded-outcome.ts";
import type { ClaimedJob, JobOutcome, JobPorts } from "../../../core/kernel/job-outcome.ts";
import {
  restoredSingleCall,
  singleCallOf,
  spentSingleCall,
} from "../../../core/kernel/job-single-call.ts";
import { publishedOutcome } from "./ai-kind-publish.ts";
import type { AiKindDeclaration } from "./ai-kind-types.ts";
import { runAiTask } from "./ai-tasks.ts";

type Refused<Context, Result, Basis> = Readonly<{
  declaration: Readonly<AiKindDeclaration<Context, Result, Basis>>;
  job: Readonly<ClaimedJob>;
  context: Context;
  result: Readonly<AiRefused & { readonly taskId: number | null }>;
}>;

function noRequestSent(
  result: Readonly<{ kind: string; taskId?: number | null; undispatched?: true | undefined }>,
): boolean {
  return result.kind === "run-again" || result.taskId === null || result.undispatched === true;
}

async function refusedOutcome<Context, Result, Basis>(
  db: Database,
  { declaration, job, context, result }: Refused<Context, Result, Basis>,
) {
  const refusal = declaration.refused?.(db, context, result.reason);

  const outcome = await refusalOutcome(db, job, {
    result,
    current: declaration.current(context),
    label: declaration.label,
    final: singleCallOf(job) !== "ordinary" && !noRequestSent(result),
    writes: refusal?.writes ?? [],
  });

  if (refusal?.event !== undefined && !("deferredUntil" in outcome)) {
    report(refusal.event, { reason: result.reason });
  }

  return outcome;
}

async function preparedForCall<Context, Result, Basis>(
  declaration: Readonly<AiKindDeclaration<Context, Result, Basis>>,
  ports: JobPorts,
  job: Readonly<ClaimedJob>,
) {
  const prepared = await declaration.prepare(ports, job);
  const single = singleCallOf(job);

  if (prepared.kind === "settled" || single === "ordinary") return prepared;

  if (single === "spent") return { kind: "settled", outcome: { writes: [] } } as const;

  return (await spentSingleCall(ports.db, job))
    ? prepared
    : ({ kind: "settled", outcome: lostClaim(ports.db) } as const);
}

async function attemptedTask<Context, Result, Basis>(
  ports: JobPorts,
  ai: ModelAi & Readonly<{ revision: number }>,
  job: Readonly<ClaimedJob>,
  {
    declaration,
    prepared,
  }: Readonly<{
    declaration: Readonly<AiKindDeclaration<Context, Result, Basis>>;
    prepared: Readonly<
      Extract<Awaited<ReturnType<typeof preparedForCall<Context, Result, Basis>>>, { kind: "ask" }>
    >;
  }>,
) {
  const result = await runAiTask(
    ports,
    ai,
    declaration.task(prepared.context),
    {
      text: prepared.input,
      inputRevision: prepared.inputRevision,
      attempts: job.attempts + 1,
      maxOutputTokens: prepared.maxOutputTokens,
    },
    { job, revision: ai.revision },
  );

  if (noRequestSent(result) && singleCallOf(job) === "unspent") {
    await restoredSingleCall(ports.db, job);
  }

  return result;
}

export function modelAttempt<Context, Result, Basis>(
  declaration: Readonly<AiKindDeclaration<Context, Result, Basis>>,
) {
  return async (
    ports: JobPorts,
    job: Readonly<ClaimedJob>,
    ai: ModelAi & Readonly<{ revision: number }>,
  ): Promise<JobOutcome> => {
    const prepared = await preparedForCall(declaration, ports, job);

    if (prepared.kind === "settled") return prepared.outcome;

    const { context } = prepared;

    const result = await attemptedTask(ports, ai, job, { declaration, prepared });

    if (result.kind === "claim-lost") return lostClaim(ports.db);

    if (result.kind === "run-again") {
      return { deferredUntil: Date.now(), wait: null, countsAttempt: false, writes: [] };
    }

    if (result.taskId !== null) prepared.started?.(result.taskId);

    if (result.kind !== "done") {
      return refusedOutcome(ports.db, { declaration, job, context, result });
    }

    return publishedOutcome(ports.db, declaration, {
      context,
      result: result.result,
      taskId: result.taskId,
      by: { provider: result.provider, model: result.model },
      executor: "model",
      basis: prepared.basis,
    });
  };
}
