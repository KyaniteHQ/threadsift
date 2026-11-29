import { useMemo } from "react";

import { AI_SECTION } from "./AiSection.tsx";
import { BOT_UPDATE_SECTION } from "./BotUpdateSection.tsx";
import { GITHUB_SECTION } from "./GithubSection.tsx";
import { GROK_BOT_SECTION } from "./GrokBotSection.tsx";
import { LoadedSection } from "./LoadedSection.tsx";
import { SectionList } from "./SectionList.tsx";
import type { SettingsLoad } from "./settings-load-types.ts";
import { type SectionEntry, linksOf } from "./settings-part.ts";
import { X_SECTION, useXRefresh } from "./XSection.tsx";

type XState = ReturnType<typeof useXRefresh>;

interface ProviderState extends XState {
  readonly loaded: SettingsLoad;
}

const PROVIDERS: readonly SectionEntry<ProviderState>[] = [
  { link: AI_SECTION, draw: ({ loaded }) => <LoadedSection {...AI_SECTION} initial={loaded.ai} /> },
  {
    link: X_SECTION,
    draw: ({ x, version }) => <LoadedSection key={version} {...X_SECTION} initial={x} />,
  },
  {
    link: GITHUB_SECTION,
    draw: ({ loaded }) => <LoadedSection {...GITHUB_SECTION} initial={loaded.github} />,
  },
  {
    link: GROK_BOT_SECTION,
    draw: ({ loaded, refresh }) => (
      <LoadedSection {...GROK_BOT_SECTION} initial={loaded.grokBot} after={refresh} />
    ),
  },
  {
    link: BOT_UPDATE_SECTION,
    draw: ({ loaded }) => <LoadedSection {...BOT_UPDATE_SECTION} initial={loaded.botUpdate} />,
  },
];

export const PROVIDER_LINKS = linksOf(PROVIDERS);

export function ProviderSections({ loaded }: Readonly<{ loaded: SettingsLoad }>) {
  const { x, version, refresh } = useXRefresh(loaded.x);
  const state = useMemo(() => ({ x, version, refresh, loaded }), [x, version, refresh, loaded]);

  return <SectionList entries={PROVIDERS} state={state} />;
}
