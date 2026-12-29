import { AiSection } from "./AiSection.tsx";
import { BackupSection } from "./BackupSection.tsx";
import { BotUpdateSection } from "./BotUpdateSection.tsx";
import { GithubSection } from "./GithubSection.tsx";
import { GrokBotSection } from "./GrokBotSection.tsx";
import { LookSection } from "./LookSection.tsx";
import { ObsidianSection } from "./ObsidianSection.tsx";
import { OwnerKeySection } from "./OwnerKeySection.tsx";
import { RedditSection } from "./RedditSection.tsx";
import type { SettingsLoad } from "./settings-load-types.ts";
import { TokensSection } from "./TokensSection.tsx";
import { useXSettings } from "./use-x-settings.ts";
import { XSection } from "./XSection.tsx";

export function SettingsSections({ loaded }: Readonly<{ loaded: SettingsLoad }>) {
  const x = useXSettings(loaded.x);

  return (
    <>
      <LookSection />
      <AiSection initial={loaded.ai} />
      <GrokBotSection initial={loaded.grokBot} after={x.reload} />
      <BotUpdateSection initial={loaded.botUpdate} />
      <XSection {...x} />
      <RedditSection archive={loaded.reddit} account={loaded.redditAccount} />
      <GithubSection initial={loaded.github} />
      <ObsidianSection initial={loaded.obsidian} />
      <BackupSection initial={loaded.backup} dailyCopy={loaded.dailyCopy} />
      <OwnerKeySection />
      <TokensSection initial={loaded.tokens} />
    </>
  );
}
