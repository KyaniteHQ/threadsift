import { sql } from "drizzle-orm";
import type { SQLWrapper } from "drizzle-orm";

import { failedAiTask } from "../../../core/ai-tasks/ai-task-lifecycle.ts";
import { CLI_EXECUTOR, TEXT_DROPPED } from "../../../core/ai-tasks/ai-task-state.ts";
import { AI_DEADLINE_MS, refusedAi } from "../../../core/contract/ai-contract.ts";
import type {
  AiExecution,
  AiRefused,
  AiTaskDefinition,
  ModelAi,
  ResolvedCliConnection,
} from "../../../core/contract/ai-contract.ts";
import { within } from "../../../core/contract/deadline.ts";
import { holding } from "../../../core/jobs/job-rows.ts";
import type { CliRunner } from "../../../core/kernel/ai-runtime.ts";
import { bestEffort, logFailure } from "../../../core/kernel/failure-log.ts";
import { evenIfOvertaken, guardHolds } from "../../../core/kernel/guards.ts";
import type { AiPorts } from "../../../core/kernel/ports.ts";
import { runnerFor } from "./ai-run.ts";
import { settingsAsLoaded } from "./ai-settings-revision.ts";
import { VERIFICATION, WORK, insertTask } from "./ai-task-writes.ts";
import type { OwningJob } from "./bot-task-start.ts";

type DoneTask<Result> = Extract<AiExecution<Result>, { kind: "done" }> & {
  readonly taskId: number;
};

export type RefusedTask = AiRefused & { readonly taskId: number | null };

type TaskResult<Result> = DoneTask<Result> | RefusedTask;

type NotStarted = { readonly kind: "claim-lost" } | { readonly kind: "run-again" };

const CLAIM_LOST: NotStarted = { kind: "claim-lost" };

const RUN_AGAIN: NotStarted = { kind: "run-again" };

const PLACE_WAIT_MS = 60_000;

interface TaskOwner {
  readonly job: OwningJob;
  readonly revision: number;
  readonly holds: Readonly<SQLWrapper>;
}

function startTask(
  ports: AiPorts,
  kind: string,
  inputRevision: number,
  owner: Readonly<TaskOwner> | null,
) {
  return insertTask(
    ports.db,
    {
      kind,
      ...TEXT_DROPPED,
      inputRevision,
      deadline: Date.now() + AI_DEADLINE_MS,
      executor: CLI_EXECUTOR,
      itemId: owner?.job.itemId ?? null,
      jobId: owner?.job.id ?? null,
      callbackHash: null,
      context: null,
      ...(owner === null ? VERIFICATION : WORK),
    },
    modelTaskHolds(owner),
  );
}

function modelTaskHolds(owner: Readonly<TaskOwner> | null): SQLWrapper {
  return owner === null
    ? sql`1`
    : sql`${holding(owner.job)} and ${settingsAsLoaded(owner.revision)} and ${owner.holds}`;
}

async function notStarted(ports: AiPorts, owner: Readonly<TaskOwner> | null): Promise<NotStarted> {
  return owner !== null && (await guardHolds(ports.db, holding(owner.job)))
    ? RUN_AGAIN
    : CLAIM_LOST;
}

interface TaskInput {
  readonly text: string;
  readonly inputRevision: number;
}

export function runAiTask<Result>(
  ports: AiPorts,
  ai: ModelAi,
  definition: AiTaskDefinition<Result>,
  input: Readonly<TaskInput>,
  owner: null,
  attempt: AbortSignal | null,
): Promise<TaskResult<Result>>;
export function runAiTask<Result>(
  ports: AiPorts,
  ai: ModelAi,
  definition: AiTaskDefinition<Result>,
  input: Readonly<TaskInput>,
  owner: Readonly<TaskOwner>,
  attempt: AbortSignal | null,
): Promise<TaskResult<Result> | NotStarted>;
export async function runAiTask<Result>(
  ports: AiPorts,
  ai: ModelAi,
  definition: AiTaskDefinition<Result>,
  input: Readonly<TaskInput>,
  owner: Readonly<TaskOwner> | null,
  attempt: AbortSignal | null,
): Promise<TaskResult<Result> | NotStarted> {
  if (ai.readiness !== "ready") {
    return { ...refusedAi(ai.readiness), taskId: null };
  }

  const runner = runnerFor(ports.ai, ai.config.provider);

  if (runner === undefined) return { ...refusedAi("provider-unavailable"), taskId: null };

  const config = runner.resolve(ai.config);

  if (config.kind === "refused") return { ...config, taskId: null };

  const limit = AbortSignal.timeout(owner === null ? AI_DEADLINE_MS : PLACE_WAIT_MS);
  const wait = within(attempt ?? undefined, limit);

  const result = await runner.inPlace(wait, async () => {
    const task = await startTask(ports, definition.kind, input.inputRevision, owner);

    if (task === null) return notStarted(ports, owner);

    const request = { config, text: input.text, taskId: task.id };

    return execute(ports, runner, definition, request, owner === null ? wait : attempt);
  });

  if (result !== null) return result;

  return owner === null ? { ...refusedAi("timeout"), taskId: null } : RUN_AGAIN;
}

async function execute<Result>(
  ports: AiPorts,
  runner: Readonly<CliRunner>,
  definition: AiTaskDefinition<Result>,
  {
    config,
    text,
    taskId,
  }: Readonly<{ config: ResolvedCliConnection; text: string; taskId: number }>,
  attempt: AbortSignal | null,
): Promise<TaskResult<Result>> {
  const deadline = AbortSignal.timeout(AI_DEADLINE_MS);
  const signal = within(attempt ?? undefined, deadline);

  try {
    const result = await runner.run(
      {
        config,
        input: text,
        instructions: definition.instructions,
        schema: definition.schema,
      },
      signal,
    );

    if (result.kind !== "done") {
      await evenIfOvertaken(failedAiTask(ports.db, taskId, result));

      return { ...result, taskId };
    }

    return { ...result, taskId };
  } catch (error) {
    logFailure("ai-task-run-failed", { taskId }, error);

    return failTask(ports, taskId);
  }
}

export async function failTask(ports: AiPorts, taskId: number) {
  const failure = { ...refusedAi("unreachable"), taskId };

  await bestEffort({ event: "ai-task-failure-not-recorded", fields: { taskId } }, () =>
    failedAiTask(ports.db, taskId, failure),
  );

  return failure;
}
