import { AI_SECTION } from "./AiSection.tsx";
import { GITHUB_SECTION } from "./GithubSection.tsx";
import { GROK_BOT_SECTION } from "./GrokBotSection.tsx";
import { LoadedSection } from "./LoadedSection.tsx";
import type { SettingsLoad } from "./settings-load-types.ts";
import { X_SECTION, useXRefresh } from "./XSection.tsx";

export const PROVIDER_LINKS = [AI_SECTION, X_SECTION, GITHUB_SECTION, GROK_BOT_SECTION];

export function ProviderSections({ loaded }: Readonly<{ loaded: SettingsLoad }>) {
  const { x, version, refresh } = useXRefresh(loaded.x);

  return (
    <>
      <LoadedSection {...AI_SECTION} initial={loaded.ai} />
      <LoadedSection key={version} {...X_SECTION} initial={x} />
      <LoadedSection {...GITHUB_SECTION} initial={loaded.github} />
      <LoadedSection {...GROK_BOT_SECTION} initial={loaded.grokBot} after={refresh} />
    </>
  );
}
