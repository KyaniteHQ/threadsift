import type { VaultView } from "../../src/core/contract/vault-contract.ts";
import { OBSIDIAN_ID } from "./address.ts";
import { LoadedSection } from "./LoadedSection.tsx";
import type { SectionSpec } from "./LoadedSection.tsx";
import { OBSIDIAN_TEXT as TEXT } from "./obsidian-text.ts";
import { ObsidianForm } from "./ObsidianForm.tsx";
import type { Loaded } from "./settings-load-types.ts";

export const OBSIDIAN_SECTION: SectionSpec<VaultView> = {
  id: OBSIDIAN_ID,
  title: TEXT.title,
  intro: TEXT.intro,
  loadFailed: TEXT.loadFailed,
  Form: ObsidianForm,
};

export function ObsidianSection({ initial }: Readonly<{ initial: Loaded<VaultView> | undefined }>) {
  const container = initial?.kind === "ready" && initial.view.folderAvailable;

  return (
    <LoadedSection
      {...OBSIDIAN_SECTION}
      intro={container ? TEXT.containerIntro : TEXT.intro}
      initial={initial}
    />
  );
}
