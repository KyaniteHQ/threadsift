import { AiSection } from "./AiSection.tsx";
import { BotUpdateSection } from "./BotUpdateSection.tsx";
import { GithubSection } from "./GithubSection.tsx";
import { GrokBotSection } from "./GrokBotSection.tsx";
import { LibrarySections } from "./LibrarySections.tsx";
import { LookSection } from "./LookSection.tsx";
import { RedditSection } from "./RedditSection.tsx";
import type { SettingsLoad } from "./settings-load-types.ts";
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
      <LibrarySections loaded={loaded} />
    </>
  );
}
