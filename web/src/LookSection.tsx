import { useId } from "react";

import { STYLE } from "../../design/system/settings-table.ts";
import { LookChoices, ResetLook } from "./LookChoices.tsx";
import { SettingsSection } from "./SettingsSection.tsx";
import { useShell } from "./shell-context.ts";
import { StylePictures } from "./StylePictures.tsx";

export function LookSection() {
  const { look } = useShell();
  const idBase = useId();

  return (
    <SettingsSection id="look">
      <StylePictures look={look} labelId={`${idBase}-${STYLE.key}`} />
      <LookChoices look={look} idBase={idBase} />
      <ResetLook look={look} idBase={idBase} />
    </SettingsSection>
  );
}
