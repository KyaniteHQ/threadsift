import type { SQLWrapper } from "drizzle-orm";
import type { z } from "zod";

import type { AiRefusal, AiTaskDefinition } from "../../../core/contract/ai-contract.ts";
import type { JobKindAbout } from "../../../core/contract/job-contract.ts";
import type { AiTaskRow, GROK_BOT_EXECUTOR } from "../../../core/kernel/ai-task-state.ts";
import type { Database } from "../../../core/kernel/database.ts";
import type { GuardedOutcome } from "../../../core/kernel/guarded-outcome.ts";
import type { ClaimOf, JobOutcome, JobPorts, JobWrites } from "../../../core/kernel/job-outcome.ts";
import type { BotAnswering, BotInstructions } from "./bot-task-answering.ts";
import type { BotTaskStart } from "./bot-task-start.ts";

export type AiJob = ClaimOf<JobKindAbout<"item" | "topic" | "library">>;

interface BotAsk<Context> {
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

type PlainAsked<Context> = Omit<Asked<Context, undefined>, "basis">;

type Prepared<Ask> = { readonly kind: "settled"; readonly outcome: JobOutcome } | Ask;

interface Answerer {
  readonly provider: string;
  readonly model: string | null;
}

interface Answering<Context, Result> {
  readonly context: Context;
  readonly result: Result;
  readonly taskId: number;
  readonly by: Answerer;
}

export type Answered<Context, Result, Basis> = Answering<Context, Result> &
  (
    | { readonly executor: "model"; readonly basis: Basis }
    | { readonly executor: typeof GROK_BOT_EXECUTOR }
  );

export interface Stored<Result = never> {
  readonly writes: JobWrites;
  readonly also?: SQLWrapper | undefined;
  readonly result?: Result | undefined;
  readonly continuation?: JobWrites | undefined;
  readonly settle?: ((outcome: GuardedOutcome) => JobOutcome | Promise<JobOutcome>) | undefined;
}

interface Refusal {
  readonly writes?: JobWrites | undefined;
  readonly event?: string | undefined;
}

type Prepare<Ask, Job extends AiJob = AiJob> = (
  ports: JobPorts,
  job: Job,
) => Promise<Prepared<Ask>>;

export interface AiKindDeclaration<Context, Result, Basis, Job extends AiJob = AiJob> {
  readonly kind: string;
  readonly context: z.ZodType<Context>;
  readonly label: string;
  readonly task: (context: Context) => AiTaskDefinition<Result>;
  readonly current: (context: Context) => SQLWrapper;
  readonly holds?: ((context: Context) => SQLWrapper) | undefined;
  readonly prepare: Prepare<Asked<Context, Basis>, Job>;
  readonly publish: (
    db: Database,
    answered: Readonly<Answered<Context, Result, Basis>>,
  ) => Stored<Result> | Promise<Stored<Result>>;
  readonly refused?: ((db: Database, context: Context, reason: AiRefusal) => Refusal) | undefined;
}

export type PlainDeclaration<Context, Result, Job extends AiJob = AiJob> = Omit<
  AiKindDeclaration<Context, Result, undefined, Job>,
  "prepare"
> & { readonly prepare: Prepare<PlainAsked<Context>, Job> };

export interface BotOnlyDeclaration<Context, Job extends AiJob = AiJob> {
  readonly kind: string;
  readonly context: z.ZodType<Context>;
  readonly current: (context: Context) => SQLWrapper;
  readonly describe: (context: Context) => BotInstructions;
  readonly prepare: Prepare<BotAsk<Context>, Job>;
}

type BotPreparation =
  | {
      readonly kind: "ask";
      readonly start: BotTaskStart;
      readonly started?: ((taskId: number) => void) | undefined;
    }
  | { readonly kind: "settled"; readonly outcome: JobOutcome };

export type SentTask = Readonly<Pick<AiTaskRow, "id" | "kind" | "context">>;

export interface KindFace<Job extends AiJob = AiJob> {
  readonly prepare: (ports: JobPorts, job: Job) => Promise<BotPreparation>;
  readonly current: (context: string) => SQLWrapper;
  readonly describe: BotAnswering["describe"];
  readonly apply: (ports: JobPorts, job: Job, task: Readonly<AiTaskRow>) => Promise<JobOutcome>;
}

export interface ResultFace<Job extends AiJob = AiJob> extends KindFace<Job>, BotAnswering {}

type Attempt<Job extends AiJob = AiJob> = (ports: JobPorts, job: Job) => Promise<JobOutcome>;

export interface BotTaskKind<Job extends AiJob = AiJob> extends ResultFace<Job> {
  readonly attempt: Attempt<Job>;
}

export interface IntakeKind<Job extends AiJob = AiJob> extends KindFace<Job> {
  readonly attempt: Attempt<Job>;
}
