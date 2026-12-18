import { sql } from "drizzle-orm";
import type { SQLWrapper } from "drizzle-orm";

import { AI_DEADLINE_MS, modelOf, refusedAi } from "../../../core/contract/ai-contract.ts";
import type {
  AiConnection,
  ModelAi,
  AiRefused,
  AiTaskDefinition,
} from "../../../core/contract/ai-contract.ts";
import { within } from "../../../core/contract/deadline.ts";
import type { Provider } from "../../../core/contract/provider-families.ts";
import { CURRENT_REVISION } from "../../../core/kernel/ai-settings-revision.ts";
import { failedAiTask, insertTask } from "../../../core/kernel/ai-task-rows.ts";
import { bestEffort, logFailure } from "../../../core/kernel/failure-log.ts";
import { guardHolds } from "../../../core/kernel/guards.ts";
import { holding } from "../../../core/kernel/job-rows.ts";
import type { AiPorts } from "../../../core/kernel/ports.ts";
import type { JobRow } from "../../../core/kernel/schema.ts";
import { allowsUrl, providersOf, resolveCli, runAi } from "./ai-run.ts";

interface DoneTask<Result> {
  readonly kind: "done";
  readonly result: Result;
  readonly taskId: number;
  readonly provider: Provider;
  readonly model: string | null;
}

type TaskResult<Result> = DoneTask<Result> | (AiRefused & { readonly taskId: number | null });

type NotStarted = { readonly kind: "claim-lost" } | { readonly kind: "run-again" };

const CLAIM_LOST: NotStarted = { kind: "claim-lost" };

const RUN_AGAIN: NotStarted = { kind: "run-again" };

type OwningJob = Readonly<
  Pick<JobRow, "id" | "attempts" | "attemptGeneration"> & { readonly itemId?: number }
>;

interface TaskOwner {
  readonly job: OwningJob;
  readonly revision: number;
}

interface TaskOrigin {
  readonly executor: string;
  readonly provider: Provider | null;
  readonly model: string | null;
}

type SavedConfig = Readonly<Extract<ModelAi, { state: "ready" }>["config"]>;

function originOf(config: Readonly<AiConnection>): TaskOrigin {
  return { executor: config.kind, provider: config.provider, model: modelOf(config) };
}

function unavailableOriginOf(config: SavedConfig): TaskOrigin {
  const model = config.kind === "cli" && config.choice !== "custom" ? "" : (config.model ?? "");

  return { executor: config.kind, provider: config.provider, model: modelOf({ model }) };
}

function executionConfig({ ai }: AiPorts, config: SavedConfig) {
  if (!providersOf(ai).includes(config.provider)) return null;

  return config.kind === "cli" ? resolveCli(ai, config) : config;
}

function startTask(
  ports: AiPorts,
  kind: string,
  text: string,
  input: Readonly<{ inputRevision: number; attempts: number }>,
  origin: Readonly<TaskOrigin>,
  { itemId, holds }: Readonly<{ itemId: number | null; holds: Readonly<SQLWrapper> }>,
) {
  return insertTask(
    ports.db,
    {
      kind,
      inputs: text,
      inputRevision: input.inputRevision,
      attempts: input.attempts,
      deadline: Date.now() + AI_DEADLINE_MS,
      ...origin,
      itemId,
      jobId: null,
      callbackHash: null,
      context: null,
    },
    holds,
  );
}

function settingsAsLoaded(revision: number): SQLWrapper {
  return sql`${CURRENT_REVISION} = ${revision}`;
}

function modelTaskHolds(owner: Readonly<TaskOwner> | null): SQLWrapper {
  return owner === null
    ? sql`1`
    : sql`${holding(owner.job)} and ${settingsAsLoaded(owner.revision)}`;
}

async function notStarted(ports: AiPorts, owner: Readonly<TaskOwner> | null): Promise<NotStarted> {
  return owner !== null && (await guardHolds(ports.db, holding(owner.job)))
    ? RUN_AGAIN
    : CLAIM_LOST;
}

async function refusedAsLoaded<Refusal>(
  ports: AiPorts,
  refusal: Refusal,
  owner: Readonly<TaskOwner> | null,
): Promise<Refusal | NotStarted> {
  return owner === null || (await guardHolds(ports.db, settingsAsLoaded(owner.revision)))
    ? refusal
    : RUN_AGAIN;
}

interface TaskInput {
  readonly text: string;
  readonly inputRevision: number;
  readonly attempts: number;
  readonly maxOutputTokens: number;
}

export function runAiTask<Result>(
  ports: AiPorts,
  ai: ModelAi,
  definition: AiTaskDefinition<Result>,
  input: Readonly<TaskInput>,
  owner: null,
  attempt?: AbortSignal,
): Promise<TaskResult<Result>>;
export function runAiTask<Result>(
  ports: AiPorts,
  ai: ModelAi,
  definition: AiTaskDefinition<Result>,
  input: Readonly<TaskInput>,
  owner: Readonly<TaskOwner>,
  attempt?: AbortSignal,
): Promise<TaskResult<Result> | NotStarted>;
export async function runAiTask<Result>(
  ports: AiPorts,
  ai: ModelAi,
  definition: AiTaskDefinition<Result>,
  input: Readonly<TaskInput>,
  owner: Readonly<TaskOwner> | null,
  attempt?: AbortSignal,
): Promise<TaskResult<Result> | NotStarted> {
  if (ai.state !== "ready") {
    return refusedAsLoaded(ports, { ...refusedAi(ai.state), taskId: null }, owner);
  }

  const config = executionConfig(ports, ai.config);

  if (config?.kind === "refused") return refusedAsLoaded(ports, { ...config, taskId: null }, owner);
  if (config?.kind === "http" && !allowsUrl(ports.ai, config.baseUrl)) {
    return refusedAsLoaded(ports, { ...refusedAi("refused"), taskId: null }, owner);
  }
  const text = definition.prepareInput(input.text);

  const origin = config === null ? unavailableOriginOf(ai.config) : originOf(config);
  const task = await startTask(ports, definition.kind, text, input, origin, {
    itemId: owner?.job.itemId ?? null,
    holds: modelTaskHolds(owner),
  });

  if (task === null) return notStarted(ports, owner);

  if (config === null) return failTask(ports, task.id, "provider-unavailable");

  return execute(
    ports,
    definition,
    { config, text, taskId: task.id, maxOutputTokens: input.maxOutputTokens },
    attempt,
  );
}

async function execute<Result>(
  ports: AiPorts,
  definition: AiTaskDefinition<Result>,
  {
    config,
    text,
    taskId,
    maxOutputTokens,
  }: Readonly<{
    config: AiConnection;
    text: string;
    taskId: number;
    maxOutputTokens: number;
  }>,
  attempt: AbortSignal | undefined,
): Promise<TaskResult<Result>> {
  const deadline = AbortSignal.timeout(AI_DEADLINE_MS);
  const signal = within(attempt, deadline);

  try {
    const result = await runAi(
      ports.ai,
      {
        config,
        input: text,
        instructions: definition.instructions,
        schema: definition.schema,
        maxOutputTokens,
      },
      signal,
    );

    if (result.kind !== "done") {
      await failedAiTask(ports.db, taskId, result);

      return { ...result, taskId };
    }

    return { ...result, taskId, provider: config.provider, model: modelOf(config) };
  } catch (error) {
    logFailure("ai-task-run-failed", { taskId }, error);

    return failTask(ports, taskId);
  }
}

export async function failTask(
  ports: AiPorts,
  taskId: number,
  reason: "unreachable" | "provider-unavailable" = "unreachable",
) {
  const failure = { ...refusedAi(reason), taskId };

  await bestEffort({ event: "ai-task-failure-not-recorded", fields: { taskId } }, () =>
    failedAiTask(ports.db, taskId, failure),
  );

  return failure;
}

const CALLER_ORIGIN: TaskOrigin = { executor: "caller", provider: null, model: null };

export async function startCallerTask(
  ports: AiPorts,
  kind: string,
  text: string,
  input: Readonly<{ inputRevision: number; attempts: number }>,
  owner: OwningJob,
) {
  const task = await startTask(ports, kind, text, input, CALLER_ORIGIN, {
    itemId: owner.itemId ?? null,
    holds: holding(owner),
  });

  return task?.id ?? null;
}
