import { useMemo } from "react";

import { AI_SECTION } from "./AiSection.tsx";
import { BOT_UPDATE_SECTION } from "./BotUpdateSection.tsx";
import { GITHUB_SECTION } from "./GithubSection.tsx";
import { GROK_BOT_SECTION } from "./GrokBotSection.tsx";
import { LoadedSection } from "./LoadedSection.tsx";
import { SectionList } from "./SectionList.tsx";
import type { SettingsLoad } from "./settings-load-types.ts";
import { linksOf } from "./settings-part.ts";
import type { SectionEntry } from "./settings-part.ts";
import { useXSettings } from "./use-x-settings.ts";
import { X_SECTION, XSection } from "./XSection.tsx";

type XState = ReturnType<typeof useXSettings>;

interface ProviderState extends XState {
  readonly loaded: SettingsLoad;
}

const PROVIDERS: ReadonlyArray<SectionEntry<ProviderState>> = [
  {
    link: { ...AI_SECTION, read: "ai" },
    draw: ({ loaded }) => <LoadedSection {...AI_SECTION} initial={loaded.ai} />,
  },
  {
    link: { ...X_SECTION, read: "x" },
    draw: (state) => <XSection {...state} />,
  },
  {
    link: { ...GITHUB_SECTION, read: "github" },
    draw: ({ loaded }) => <LoadedSection {...GITHUB_SECTION} initial={loaded.github} />,
  },
  {
    link: { ...GROK_BOT_SECTION, read: "grokBot" },
    draw: ({ loaded, reload }) => (
      <LoadedSection {...GROK_BOT_SECTION} initial={loaded.grokBot} after={reload} />
    ),
  },
  {
    link: { ...BOT_UPDATE_SECTION, read: "botUpdate" },
    draw: ({ loaded }) => <LoadedSection {...BOT_UPDATE_SECTION} initial={loaded.botUpdate} />,
  },
];

export const PROVIDER_LINKS = linksOf(PROVIDERS);

export function ProviderSections({ loaded }: Readonly<{ loaded: SettingsLoad }>) {
  const { x, patch, refreshReader, reload } = useXSettings(loaded.x);
  const state = useMemo(
    () => ({ x, patch, refreshReader, reload, loaded }),
    [x, patch, refreshReader, reload, loaded],
  );
  return <SectionList entries={PROVIDERS} state={state} />;
}
