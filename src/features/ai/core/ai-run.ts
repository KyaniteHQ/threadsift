import type { CliRecommendation } from "../../../core/contract/ai-contract.ts";
import { GROK_BOT_PROVIDER } from "../../../core/contract/ai-provider-contract.ts";
import type { CliProvider, Provider } from "../../../core/contract/ai-provider-contract.ts";
import type { ModelList } from "../../../core/contract/ai-settings-contract.ts";
import type { AiRuntime, CliRunner } from "../../../core/kernel/ai-runtime.ts";

export function runnerFor(
  { cli }: Readonly<AiRuntime>,
  provider: CliProvider,
): CliRunner | undefined {
  return cli.find((runner) => runner.provider === provider);
}

export function providersOf({ cli }: Readonly<AiRuntime>): ReadonlyArray<Provider> {
  return [...cli.map(({ provider }) => provider), GROK_BOT_PROVIDER];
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

export function modelListsOf({
  cli,
}: Readonly<AiRuntime>): Readonly<Partial<Record<CliProvider, ModelList>>> {
  return Object.fromEntries(cli.map(({ provider, modelList }) => [provider, modelList]));
}

export async function signedIn({ cli }: Readonly<AiRuntime>): Promise<ReadonlyArray<CliProvider>> {
  const states = await Promise.all(
    cli.map(async (runner) => [runner, await runner.signedIn()] as const),
  );

  return states.flatMap(([runner, isSignedIn]) => (isSignedIn ? [runner.provider] : []));
}
