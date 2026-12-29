import type { SQLWrapper } from "drizzle-orm";
import type { z } from "zod";

import type { AiTaskRow, GROK_BOT_EXECUTOR } from "../../../core/ai-tasks/ai-task-state.ts";
import type { AiRefusal, AiTaskDefinition } from "../../../core/contract/ai-contract.ts";
import type {
  ClaimedItemJob,
  JobOutcome,
  JobPorts,
  JobWrites,
} from "../../../core/jobs/job-outcome.ts";
import type { Database } from "../../../core/kernel/database.ts";
import type { BotAnswering, BotInstructions } from "./bot-task-answering.ts";
import type { BotTaskStart } from "./bot-task-start.ts";
import type { Stored } from "./guarded-outcome.ts";

export interface BotAsk<Context> {
  readonly kind: "ask";
  readonly context: Context;
  readonly input: string;
  readonly inputRevision: number;
}

interface Asked<Context, Basis> extends BotAsk<Context> {
  readonly maxOutputTokens: number;
  readonly basis: Basis;
  readonly started?: ((taskId: number) => void) | undefined;
}

type Prepared<Ask> = { readonly kind: "settled"; readonly outcome: JobOutcome } | Ask;

interface Answering<Context, Result> {
  readonly context: Context;
  readonly result: Result;
  readonly taskId: number;
}

export type Answered<Context, Result, Basis> = Answering<Context, Result> &
  (
    | { readonly executor: "model"; readonly basis: Basis }
    | { readonly executor: typeof GROK_BOT_EXECUTOR }
  );

type Prepare<Ask> = (ports: JobPorts, job: ClaimedItemJob) => Promise<Prepared<Ask>>;

export interface AiKindDeclaration<Context, Result, Basis> {
  readonly kind: string;
  readonly context: z.ZodType<Context>;
  readonly label: string;
  readonly task: (context: Context) => AiTaskDefinition<Result>;
  readonly holds: (context: Context) => SQLWrapper;
  readonly prepare: Prepare<Asked<Context, Basis>>;
  readonly publish: (
    db: Database,
    answered: Readonly<Answered<Context, Result, Basis>>,
  ) => Stored<Result> | Promise<Stored<Result>>;
  readonly refused?: ((db: Database, context: Context, reason: AiRefusal) => JobWrites) | undefined;
}

export interface BotOnlyDeclaration<Context> {
  readonly kind: string;
  readonly context: z.ZodType<Context>;
  readonly holds: (context: Context) => SQLWrapper;
  readonly describe: (context: Context) => BotInstructions;
  readonly prepare: Prepare<BotAsk<Context>>;
}

type BotPreparation = Prepared<{
  readonly kind: "ask";
  readonly start: BotTaskStart;
  readonly started?: ((taskId: number) => void) | undefined;
}>;

export type SentTask = Readonly<Pick<AiTaskRow, "id" | "kind" | "context">>;

export interface KindFace {
  readonly prepare: (ports: JobPorts, job: ClaimedItemJob) => Promise<BotPreparation>;
  readonly current: (context: string) => SQLWrapper;
  readonly describe: BotAnswering["describe"];
  readonly apply: (
    ports: JobPorts,
    job: ClaimedItemJob,
    task: Readonly<AiTaskRow>,
  ) => Promise<JobOutcome>;
}

export interface ResultFace extends KindFace, BotAnswering {}

type Attempt = (ports: JobPorts, job: ClaimedItemJob) => Promise<JobOutcome>;

export interface BotTaskKind extends ResultFace {
  readonly attempt: Attempt;
}

export interface IntakeKind extends KindFace {
  readonly attempt: Attempt;
}
