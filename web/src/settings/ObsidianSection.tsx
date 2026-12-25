import type { VaultView } from "../../../src/core/contract/vault-contract.ts";
import type { Loaded } from "../base/loaded.ts";
import { LoadedSection } from "./LoadedSection.tsx";
import { OBSIDIAN_TEXT as TEXT } from "./obsidian-text.ts";
import { ObsidianForm } from "./ObsidianForm.tsx";

export function ObsidianSection({ initial }: Readonly<{ initial: Loaded<VaultView> | undefined }>) {
  const container = initial?.kind === "ready" && initial.view.folderAvailable;

  return (
    <LoadedSection
      id="obsidian"
      help={container ? TEXT.containerHelp : TEXT.help}
      loadFailed={TEXT.loadFailed}
      initial={initial}
      Form={ObsidianForm}
    />
  );
}
