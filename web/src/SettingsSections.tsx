import { Fragment } from "react";

import { BACKUP_SECTION } from "./BackupSection.tsx";
import { LoadedSection } from "./LoadedSection.tsx";
import { LOOK_LINK, LookSection } from "./LookSection.tsx";
import { OBSIDIAN_SECTION, ObsidianSection } from "./ObsidianSection.tsx";
import { OWNER_KEY_LINK, OwnerKeySection } from "./OwnerKeySection.tsx";
import { PROVIDER_LINKS, ProviderSections } from "./ProviderSections.tsx";
import { REDDIT_SECTIONS, RedditSections } from "./RedditSection.tsx";
import type { SettingsLoad } from "./settings-load-types.ts";
import type { SectionLink, SettingsPart } from "./settings-part.ts";
import { TOKENS_LINK, TokensSection } from "./TokensSection.tsx";

const SETTINGS_PARTS: ReadonlyArray<SettingsPart> = [
  { links: [LOOK_LINK], draw: () => <LookSection /> },
  { links: [OWNER_KEY_LINK], draw: () => <OwnerKeySection /> },
  { links: PROVIDER_LINKS, draw: (loaded) => <ProviderSections loaded={loaded} /> },
  { links: REDDIT_SECTIONS, draw: (loaded) => <RedditSections loaded={loaded} /> },
  {
    links: [{ ...TOKENS_LINK, read: "tokens" }],
    draw: ({ tokens }) => <TokensSection initial={tokens} />,
  },
  {
    links: [{ ...OBSIDIAN_SECTION, read: "obsidian" }],
    draw: ({ obsidian }) => <ObsidianSection initial={obsidian} />,
  },
  {
    links: [{ ...BACKUP_SECTION, read: "backup" }],
    draw: ({ backup }) => <LoadedSection {...BACKUP_SECTION} initial={backup} />,
  },
];

export const SETTINGS_LINKS: ReadonlyArray<SectionLink> = SETTINGS_PARTS.flatMap(
  ({ links }) => links,
);

export function SettingsSections({ loaded }: Readonly<{ loaded: SettingsLoad }>) {
  return SETTINGS_PARTS.map(({ links, draw }) => (
    <Fragment key={links.map(({ id }) => id).join(" ")}>{draw(loaded)}</Fragment>
  ));
}
