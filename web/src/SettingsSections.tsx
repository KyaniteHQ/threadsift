import { Fragment } from "react";

import { BACKUP_SECTION } from "./BackupSection.tsx";
import { LoadedSection } from "./LoadedSection.tsx";
import { OBSIDIAN_SECTION } from "./ObsidianSection.tsx";
import { PASSWORD_LINK, PasswordSection } from "./PasswordSection.tsx";
import { PROVIDER_LINKS, ProviderSections } from "./ProviderSections.tsx";
import { REDDIT_SECTIONS, RedditSections } from "./RedditSection.tsx";
import type { SettingsLoad } from "./settings-load-types.ts";
import type { SectionLink, SettingsPart } from "./settings-part.ts";
import { TOKENS_LINK, TokensSection } from "./TokensSection.tsx";

const SETTINGS_PARTS: readonly SettingsPart[] = [
  { links: [PASSWORD_LINK], draw: () => <PasswordSection /> },
  { links: PROVIDER_LINKS, draw: (loaded) => <ProviderSections loaded={loaded} /> },
  { links: REDDIT_SECTIONS, draw: (loaded) => <RedditSections loaded={loaded} /> },
  { links: [TOKENS_LINK], draw: ({ tokens }) => <TokensSection initial={tokens} /> },
  {
    links: [OBSIDIAN_SECTION],
    draw: ({ obsidian }) => <LoadedSection {...OBSIDIAN_SECTION} initial={obsidian} />,
  },
  {
    links: [BACKUP_SECTION],
    draw: ({ backup }) => <LoadedSection {...BACKUP_SECTION} initial={backup} />,
  },
];

export const SETTINGS_LINKS: readonly SectionLink[] = SETTINGS_PARTS.flatMap(({ links }) => links);

export function SettingsSections({ loaded }: Readonly<{ loaded: SettingsLoad }>) {
  return SETTINGS_PARTS.map(({ links, draw }) => (
    <Fragment key={links.map(({ id }) => id).join(" ")}>{draw(loaded)}</Fragment>
  ));
}
