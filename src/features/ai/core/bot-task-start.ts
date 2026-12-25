import { and, sql } from "drizzle-orm";
import type { SQL, SQLWrapper } from "drizzle-orm";

import { GROK_BOT_EXECUTOR } from "../../../core/ai-tasks/ai-task-state.ts";
import type { AiTaskRow } from "../../../core/ai-tasks/ai-task-state.ts";
import { GROK_BOT_IN_FLIGHT } from "../../../core/contract/grok-bot-contract.ts";
import type { JobPorts } from "../../../core/jobs/job-outcome.ts";
import { holding } from "../../../core/jobs/job-rows.ts";
import { guardHolds } from "../../../core/kernel/guards.ts";
import { aiTasks } from "../../../core/schema/schema.ts";
import type { JobClaim } from "../../../core/schema/schema.ts";
import { awaitsAnswerBy } from "./ai-task-progress.ts";
import { VERIFICATION, WORK, insertTask } from "./ai-task-writes.ts";
import type { TaskPurpose } from "./ai-task-writes.ts";
import { newCallbackCredential } from "./callback-credential.ts";

export const BOT_TASK_DEADLINE_MS = 60 * 60 * 1000;

export interface BotTaskStart {
  readonly kind: string;
  readonly inputs: string;
  readonly inputRevision: number;
  readonly context: string | null;
  readonly deadlineMs?: number;
  readonly holds?: Readonly<SQLWrapper>;
}

export interface BotOwner {
  readonly claim: SQL | undefined;
  readonly jobId: number | null;
  readonly itemId: number | null;
  readonly attempts: number;
  readonly purpose: TaskPurpose;
}

export type OwningJob = JobClaim & { readonly itemId?: number };

export const ownerOf = (job: OwningJob): BotOwner => ({
  claim: holding(job),
  jobId: job.id,
  itemId: job.itemId ?? null,
  attempts: job.attempts + 1,
  purpose: WORK,
});

const NO_JOB = { claim: undefined, jobId: null, itemId: null, attempts: 1 } as const;

export const VERIFY_OWNER: BotOwner = { ...NO_JOB, purpose: VERIFICATION };

export const wakeOwner = (release: number): BotOwner => ({
  ...NO_JOB,
  purpose: { purpose: "release-wake", release },
});

type BotStarted =
  | {
      readonly kind: "started";
      readonly task: Readonly<Pick<AiTaskRow, "id" | "kind" | "inputs" | "context" | "deadline">>;
      readonly token: string;
    }
  | { readonly kind: "full" }
  | { readonly kind: "lease-lost" }
  | { readonly kind: "claim-lost" };

function underCap(now: number) {
  return sql`(select count(*) from ${aiTasks} where ${aiTasks.executor} = ${GROK_BOT_EXECUTOR} and ${awaitsAnswerBy(now)}) < ${GROK_BOT_IN_FLIGHT}`;
}

export async function startBotTask(
  { db, crypto }: Readonly<Pick<JobPorts, "db" | "crypto">>,
  owner: Readonly<BotOwner>,
  start: Readonly<BotTaskStart>,
): Promise<BotStarted> {
  const now = Date.now();
  const deadline = now + (start.deadlineMs ?? BOT_TASK_DEADLINE_MS);
  const credential = newCallbackCredential(crypto);
  const { claim } = owner;
  const cap = underCap(now);

  const inserted = await insertTask(
    db,
    {
      kind: start.kind,
      inputs: start.inputs,
      inputRevision: start.inputRevision,
      attempts: owner.attempts,
      deadline,
      executor: GROK_BOT_EXECUTOR,
      provider: null,
      model: null,
      itemId: owner.itemId,
      jobId: owner.jobId,
      callbackHash: credential.hash,
      context: start.context,
      ...owner.purpose,
    },
    and(claim, start.holds, cap) ?? cap,
  );

  if (inserted !== null) {
    const { kind, inputs, context } = start;

    return {
      kind: "started",
      task: { id: inserted.id, kind, inputs, context, deadline },
      token: credential.value,
    };
  }

  if (claim !== undefined && !(await guardHolds(db, claim))) return { kind: "claim-lost" };

  if (start.holds !== undefined && !(await guardHolds(db, start.holds))) {
    return { kind: "lease-lost" };
  }

  return { kind: "full" };
}
