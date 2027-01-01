import type { CliUnavailable } from "../../core/contract/ai-settings-contract.ts";
import { isUnavailable } from "../../core/kernel/ai-runtime.ts";
import type { AiRuntime, CliRunner } from "../../core/kernel/ai-runtime.ts";
import type { LoadedFetcher } from "../../core/kernel/fetcher.ts";
import { CAPACITY } from "./capacity.ts";
import { claudeCode } from "./claude-code.ts";
import type { ClaudeEnvironment } from "./claude-code.ts";
import { leftFoldersRemoved } from "./cli-process.ts";
import { codexCli } from "./codex-cli.ts";
import type { CodexEnvironment } from "./codex-cli.ts";
import { leftPicturesRemoved } from "./codex-pictures.ts";
import { loadFetchers } from "./fetcher-modules.ts";
import { Slots } from "./slots.ts";

export interface OperatorCodeOptions {
  readonly claude: Readonly<ClaudeEnvironment>;
  readonly codex: Readonly<CodexEnvironment>;
  readonly fetchers: string | undefined;
}

interface OperatorCode {
  readonly ai: AiRuntime;
  readonly fetchers: ReadonlyArray<LoadedFetcher>;
  readonly stop: () => void;
}

export async function startOperatorCode({
  fetchers,
  claude,
  codex,
}: Readonly<OperatorCodeOptions>): Promise<OperatorCode> {
  await Promise.all([leftFoldersRemoved(), leftPicturesRemoved(codex)]);

  const loaded = await loadFetchers(fetchers);
  const [claudeAdapter, codexAdapter] = await Promise.all([
    claudeCode(claude, new Slots(CAPACITY.aiTasks["claude-code"])),
    codexCli(codex, new Slots(CAPACITY.aiTasks.codex)),
  ]);
  const adapters: ReadonlyArray<CliRunner | CliUnavailable> = [claudeAdapter, codexAdapter];
  const cli = adapters.flatMap((adapter) => (isUnavailable(adapter) ? [] : [adapter]));

  return {
    fetchers: loaded,
    ai: {
      cli,
      unavailable: adapters.filter((adapter) => isUnavailable(adapter)),
      pictures: isUnavailable(codexAdapter) ? null : codexAdapter.pictures,
    },
    stop: () => {
      for (const runner of cli) runner.stop();
    },
  };
}
