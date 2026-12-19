import type { AiRefused, ModelAi } from "../../../core/contract/ai-contract.ts";
import type { Database } from "../../../core/kernel/database.ts";
import { report } from "../../../core/kernel/failure-log.ts";
import { lostClaim, refusalOutcome } from "../../../core/kernel/guarded-outcome.ts";
import type { JobOutcome, JobPorts } from "../../../core/kernel/job-outcome.ts";
import { restoredSingleCall, spentSingleCall } from "../../../core/kernel/job-single-call.ts";
import { publishedOutcome } from "./ai-kind-publish.ts";
import type { AiJob, AiKindDeclaration } from "./ai-kind-types.ts";
import { runAiTask } from "./ai-tasks.ts";

type Refused<Context, Result, Basis, Job extends AiJob> = Readonly<{
  declaration: Readonly<AiKindDeclaration<Context, Result, Basis, Job>>;
  job: Job;
  context: Context;
  result: Readonly<AiRefused & { readonly taskId: number | null }>;
}>;

function noRequestSent(
  result: Readonly<{ kind: string; taskId?: number | null; undispatched?: true | undefined }>,
): boolean {
  return result.kind === "run-again" || result.taskId === null || result.undispatched === true;
}

async function refusedOutcome<Context, Result, Basis, Job extends AiJob>(
  db: Database,
  { declaration, job, context, result }: Refused<Context, Result, Basis, Job>,
) {
  const refusal = declaration.refused?.(db, context, result.reason);

  const outcome = await refusalOutcome(db, job, {
    result,
    current: declaration.current(context),
    label: declaration.label,
    final: job.singleCall !== null && !noRequestSent(result),
    writes: refusal?.writes ?? [],
  });

  if (refusal?.event !== undefined && !("deferredUntil" in outcome)) {
    report(refusal.event, { reason: result.reason });
  }

  return outcome;
}

async function preparedForCall<Context, Result, Basis, Job extends AiJob>(
  declaration: Readonly<AiKindDeclaration<Context, Result, Basis, Job>>,
  ports: JobPorts,
  job: Job,
) {
  const prepared = await declaration.prepare(ports, job);
  const { singleCall } = job;

  if (prepared.kind === "settled" || singleCall === null) return prepared;

  if (singleCall === "spent") return { kind: "settled", outcome: { writes: [] } } as const;

  return (await spentSingleCall(ports.db, job))
    ? prepared
    : ({ kind: "settled", outcome: lostClaim(ports.db) } as const);
}

async function attemptedTask<Context, Result, Basis, Job extends AiJob>(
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
        Awaited<ReturnType<typeof preparedForCall<Context, Result, Basis, Job>>>,
        { kind: "ask" }
      >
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
    { job, revision: ai.revision, holds: declaration.holds?.(prepared.context) },
  );

  if (noRequestSent(result) && job.singleCall === "unspent") {
    await restoredSingleCall(ports.db, job);
  }

  return result;
}

export function modelAttempt<Context, Result, Basis, Job extends AiJob>(
  declaration: Readonly<AiKindDeclaration<Context, Result, Basis, Job>>,
) {
  return async (
    ports: JobPorts,
    job: Job,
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
