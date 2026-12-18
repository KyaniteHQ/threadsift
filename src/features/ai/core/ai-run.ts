import { refusedAi } from "../../../core/contract/ai-contract.ts";
import type {
  AiExecution,
  AiTaskRequest,
  CliAiConnection,
  CliRecommendation,
  CliSelection,
} from "../../../core/contract/ai-contract.ts";
import type { CliUnavailable } from "../../../core/contract/ai-settings-contract.ts";
import { allowedAiUrl } from "../../../core/contract/ai-url.ts";
import { familiesOf } from "../../../core/contract/provider-families.ts";
import type { CliProvider, Provider } from "../../../core/contract/provider-families.ts";
import type { AiRuntime, CliRunner } from "../../../core/kernel/ai-runtime.ts";

export function runnerFor(
  { cli }: Readonly<AiRuntime>,
  provider: CliProvider,
): CliRunner | undefined {
  return cli.find((runner) => runner.provider === provider);
}

export function unavailableFor(
  { unavailable }: Readonly<AiRuntime>,
  provider: Provider,
): CliUnavailable | undefined {
  return unavailable.find((entry) => entry.provider === provider);
}

export function providersOf({ binding, cli }: Readonly<AiRuntime>): ReadonlyArray<Provider> {
  return [
    ...familiesOf("http").map(({ id }) => id),
    ...(binding === null ? [] : familiesOf("binding").map(({ id }) => id)),
    ...cli.map(({ provider }) => provider),
    ...familiesOf("bot").map(({ id }) => id),
  ];
}

export function recommendationsOf({
  cli,
}: Readonly<AiRuntime>): Readonly<Partial<Record<CliProvider, CliRecommendation>>> {
  return Object.fromEntries(
    cli.flatMap(({ provider, recommendation }) =>
      recommendation === undefined ? [] : [[provider, recommendation] as const],
    ),
  );
}

export function allowsUrl({ publicOnly }: Readonly<AiRuntime>, url: string): boolean {
  return allowedAiUrl(url, publicOnly);
}

export function resolveCli(
  ai: Readonly<AiRuntime>,
  config: Readonly<CliAiConnection>,
): CliSelection {
  return runnerFor(ai, config.provider)?.resolve(config) ?? refusedAi("not-configured");
}

export async function signedIn({ cli }: Readonly<AiRuntime>): Promise<ReadonlyArray<CliProvider>> {
  const states = await Promise.all(
    cli.map(async (runner) => [runner, await runner.signedIn()] as const),
  );

  return states.flatMap(([runner, isSignedIn]) => (isSignedIn ? [runner.provider] : []));
}

export type AiRunner = <Result>(
  task: AiTaskRequest<Result>,
  signal: AbortSignal,
) => Promise<AiExecution<Result>>;

export async function runAi<Result>(
  ai: Readonly<AiRuntime>,
  task: AiTaskRequest<Result>,
  signal: AbortSignal,
): Promise<AiExecution<Result>> {
  if (task.config.kind === "binding") {
    return ai.binding === null
      ? refusedAi("unreachable")
      : ai.binding({ ...task, config: task.config }, signal);
  }

  if (task.config.kind === "cli") {
    const runner = runnerFor(ai, task.config.provider);

    return runner === undefined
      ? refusedAi("not-configured")
      : runner.run({ ...task, config: task.config }, signal);
  }

  const { runHttp } = await import("./ai-executor.ts");

  return runHttp(ai.request, { ...task, config: task.config }, signal, ai.zeroOpenRouterPrice);
}
