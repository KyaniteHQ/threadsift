import { z } from "zod";

import { refusedAi } from "../../core/contract/ai-contract.ts";
import type {
  AiExecution,
  AiTaskRequest,
  CliAiConnection,
  CliSelection,
  ResolvedCliConnection,
} from "../../core/contract/ai-contract.ts";
import type { CliProvider } from "../../core/contract/provider-families.ts";
import type { CliRunner } from "../../core/kernel/ai-runtime.ts";
import { report } from "../../core/kernel/failure-log.ts";
import { answerWithin } from "./cli-process.ts";
import type { ProcessEnd, UnfinishedEnd } from "./cli-process.ts";
import { inSlot } from "./slots.ts";
import type { Slots } from "./slots.ts";

export const STDOUT_CAP = 1024 * 1024;

export type SignIn = "signed-in" | "signed-out" | "unknown";

export type ExitedEnd = Extract<ProcessEnd, { readonly kind: "exited" }>;

export function signInFrom(end: Readonly<ProcessEnd>, read: (exited: ExitedEnd) => SignIn): SignIn {
  return end.kind === "exited" && end.code !== null ? read(end) : "unknown";
}

export function exitCode(end: Readonly<ProcessEnd>): number | null {
  return end.kind === "exited" ? end.code : null;
}

export function endRefusal(end: UnfinishedEnd) {
  switch (end.kind) {
    case "aborted":
      return refusedAi("timeout");
    case "over-cap":
      return refusedAi("no-json");
    case "spawn-failed":
      return refusedAi("cli-not-started");
    default:
      return end satisfies never;
  }
}

export function apiRefusal(status: number) {
  switch (status) {
    case 401:
    case 402:
    case 403:
      return refusedAi("wrong-key", status);
    case 400:
    case 422:
      return refusedAi("no-json", status);
    case 404:
      return refusedAi("model-not-found", status);
    default:
      return status === 429 || status >= 500
        ? refusedAi("provider-busy", status)
        : refusedAi("unreachable", status);
  }
}

export function outputSchema(schema: z.ZodType): string {
  return JSON.stringify(z.toJSONSchema(schema, { target: "draft-7" }));
}

export function promptOf({ instructions, input }: Readonly<AiTaskRequest<unknown>>): string {
  return `${instructions}\n\n${input}`;
}

const SIGN_IN_UNKNOWN = { kind: "sign-in-unknown" } as const;

export interface Attempt<Result> {
  readonly result: AiExecution<Result> | typeof SIGN_IN_UNKNOWN;
  readonly code: number | null;
}

export abstract class SlottedCli implements CliRunner {
  abstract readonly provider: CliProvider;
  abstract readonly recommendation: CliRunner["recommendation"];
  abstract readonly modelList: CliRunner["modelList"];
  protected readonly shutdown = new AbortController();
  protected readonly slots: Slots;

  constructor(slots: Slots) {
    this.slots = slots;
  }

  protected abstract modelChoice(
    model: string | null,
  ): { readonly slug: string | null; readonly levels: ReadonlyArray<string> } | undefined;

  resolve(config: Readonly<CliAiConnection>): CliSelection {
    const base = { kind: "cli" } as const;
    const defaults = { ...base, model: null, effort: undefined };
    const recommendation = this.recommendation;

    switch (config.choice) {
      case "cli-defaults":
        return defaults;
      case "recommended":
        return recommendation === undefined
          ? defaults
          : this.select({ ...base, ...recommendation });
      case "custom":
        return this.select({
          ...base,
          model: config.model ?? recommendation?.model ?? null,
          effort: config.effort,
        });
      default:
        return config satisfies never;
    }
  }

  private select(config: Readonly<ResolvedCliConnection>): CliSelection {
    const choice = this.modelChoice(config.model);
    if (choice === undefined) return refusedAi("model-not-found", 404);
    if (config.effort !== undefined && !choice.levels.includes(config.effort)) {
      return { ...refusedAi("invalid-effort"), levels: choice.levels };
    }
    return { ...config, model: choice.slug };
  }

  protected abstract probe(signal: AbortSignal): Promise<SignIn>;

  protected abstract attempt<Result>(
    task: AiTaskRequest<Result>,
    signal: AbortSignal,
  ): Promise<Attempt<Result>>;

  protected outcome<Result>(
    end: Readonly<ProcessEnd>,
    read: (exited: Readonly<ExitedEnd>) => AiExecution<Result> | null,
  ): Attempt<Result>["result"] {
    if (end.kind !== "exited") return endRefusal(end);

    return read(end) ?? SIGN_IN_UNKNOWN;
  }

  private signIn(stop: AbortSignal): Promise<SignIn> {
    return answerWithin(stop, (signal) => this.probe(signal), "unknown");
  }

  private async signInRefusal(stop: AbortSignal) {
    const signIn = await this.signIn(stop);

    if (stop.aborted) return refusedAi("timeout");

    return refusedAi(signIn === "signed-out" ? "not-configured" : "unreachable");
  }

  stop(): void {
    this.shutdown.abort();
  }

  readonly signedIn = async (): Promise<boolean> =>
    (await this.signIn(this.shutdown.signal)) === "signed-in";

  protected stopOn(signal: AbortSignal): AbortSignal {
    return AbortSignal.any([signal, this.shutdown.signal]);
  }

  readonly inPlace = <Result>(
    signal: AbortSignal,
    work: () => Promise<Result>,
  ): Promise<Result | null> => inSlot(this.slots, this.stopOn(signal), work);

  readonly run = async <Result>(
    task: AiTaskRequest<Result>,
    signal: AbortSignal,
  ): Promise<AiExecution<Result>> => {
    const stop = this.stopOn(signal);
    const done = await this.attempt(task, stop);
    const result =
      done.result.kind === SIGN_IN_UNKNOWN.kind ? await this.signInRefusal(stop) : done.result;

    if (result.kind === "refused") {
      report("cli-refused", { provider: this.provider, reason: result.reason, exit: done.code });
    }

    return result;
  };
}
