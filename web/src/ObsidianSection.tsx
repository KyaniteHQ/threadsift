import type { VaultView } from "../../src/core/contract/vault-contract.ts";
import type { SectionSpec } from "./LoadedSection.tsx";
import { OBSIDIAN_TEXT as TEXT } from "./obsidian-text.ts";
import { ObsidianForm } from "./ObsidianForm.tsx";
import { OBSIDIAN_ID } from "./routing.ts";

export const OBSIDIAN_SECTION: SectionSpec<VaultView> = {
  id: OBSIDIAN_ID,
  title: TEXT.title,
  intro: TEXT.intro,
  introWhen: (loaded) =>
    loaded.kind === "ready" && loaded.view.folderAvailable ? TEXT.containerIntro : TEXT.intro,
  loadFailed: TEXT.loadFailed,
  Form: ObsidianForm,
};
