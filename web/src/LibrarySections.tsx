import { BackupSection } from "./BackupSection.tsx";
import { ObsidianSection } from "./ObsidianSection.tsx";
import { OwnerKeySection } from "./OwnerKeySection.tsx";
import type { SettingsLoad } from "./settings-load-types.ts";
import { TokensSection } from "./TokensSection.tsx";

export function LibrarySections({ loaded }: Readonly<{ loaded: SettingsLoad }>) {
  return (
    <>
      <ObsidianSection initial={loaded.obsidian} />
      <BackupSection initial={loaded.backup} />
      <OwnerKeySection />
      <TokensSection initial={loaded.tokens} />
    </>
  );
}
