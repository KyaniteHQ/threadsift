import type { CliRunner } from "../../core/kernel/ai-runtime.ts";
import type { LoadedFetcher } from "../../core/kernel/fetcher.ts";
import { CAPACITY } from "./capacity.ts";
import { claudeCode } from "./claude-code.ts";
import type { ClaudeEnvironment } from "./claude-code.ts";
import { codexCli } from "./codex-cli.ts";
import type { CodexEnvironment } from "./codex-cli.ts";
import { loadFetchers } from "./fetcher-modules.ts";
import { grokXFetcher } from "./grok-x.ts";
import type { GrokEnvironment, StoppableXFetcher } from "./grok-x.ts";
import { Slots } from "./slots.ts";

export interface OperatorCodeOptions {
  readonly claude: Readonly<ClaudeEnvironment>;
  readonly codex: Readonly<CodexEnvironment>;
  readonly fetchers: string | undefined;
  readonly grok: Readonly<GrokEnvironment>;
}

interface OperatorCode {
  readonly fetchers: ReadonlyArray<LoadedFetcher>;
  readonly cli: ReadonlyArray<CliRunner>;
  readonly xFetcher: StoppableXFetcher | null;
  readonly stop: () => void;
}

export async function startOperatorCode({
  fetchers,
  claude,
  codex,
  grok,
}: Readonly<OperatorCodeOptions>): Promise<OperatorCode> {
  const loaded = await loadFetchers(fetchers);
  const slots = new Slots(CAPACITY.cliTasks);
  const runners = await Promise.all([claudeCode(claude, slots), codexCli(codex, slots)]);
  const cli = runners.filter((runner) => runner !== null);
  const xFetcher = await grokXFetcher(grok);

  return {
    fetchers: loaded,
    cli,
    xFetcher,
    stop: () => {
      for (const runner of cli) runner.stop();

      xFetcher?.stop();
    },
  };
}
