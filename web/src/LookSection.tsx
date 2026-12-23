import { useId } from "react";

import { ResetLook, SettingsRows } from "./SettingsRows.tsx";
import { SettingsSection } from "./SettingsSection.tsx";
import { useShell } from "./shell-context.ts";
import { LOOK_SECTION } from "./text.ts";

export const LOOK_LINK = { id: "look", title: LOOK_SECTION.title };

export function LookSection() {
  const { look } = useShell();
  const idBase = useId();

  return (
    <SettingsSection {...LOOK_LINK} intro={LOOK_SECTION.intro}>
      <SettingsRows look={look} idBase={idBase} pictured />
      <div className="st-look-reset">
        <ResetLook look={look} idBase={idBase} />
      </div>
    </SettingsSection>
  );
}
