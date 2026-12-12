import { useMemo } from "react";

import { AI_SECTION } from "./AiSection.tsx";
import { BOT_UPDATE_SECTION } from "./BotUpdateSection.tsx";
import { GITHUB_SECTION } from "./GithubSection.tsx";
import { GROK_BOT_SECTION } from "./GrokBotSection.tsx";
import { sectionFor } from "./LoadedSection.tsx";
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
  sectionFor("ai", AI_SECTION),
  {
    link: { ...X_SECTION, read: "x" },
    draw: (state) => <XSection {...state} />,
  },
  sectionFor("github", GITHUB_SECTION),
  sectionFor("grokBot", GROK_BOT_SECTION, (state) => state.reload),
  sectionFor("botUpdate", BOT_UPDATE_SECTION),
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
