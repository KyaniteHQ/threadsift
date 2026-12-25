import { useId } from "react";

import { STYLE } from "../../../design/system/settings-table.ts";
import { useShell } from "../frame/shell-context.ts";
import { LookChoices, ResetLook } from "../look/LookChoices.tsx";
import { StylePictures } from "../look/StylePictures.tsx";
import { SettingsSection } from "./SettingsSection.tsx";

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
