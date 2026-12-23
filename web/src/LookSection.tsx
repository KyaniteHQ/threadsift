import { useId } from "react";

import { LOOK_ROWS, STYLE } from "../../design/system/settings-table.ts";
import { HelpTip } from "./HelpTip.tsx";
import { LookChoices } from "./LookChoices.tsx";
import { SettingsSection } from "./SettingsSection.tsx";
import { useShell } from "./shell-context.ts";
import { StylePictures } from "./StylePictures.tsx";
import { QUIET_BUTTON } from "./SwapButton.tsx";
import { RESET_LABEL, RESET_NOTE } from "./text.ts";

export function LookSection() {
  const { look } = useShell();
  const idBase = useId();
  const noteId = `${idBase}-reset-note`;

  return (
    <SettingsSection id="look">
      <StylePictures look={look} labelId={`${idBase}-${STYLE.key}`} />
      <div className="flex flex-col gap-s2">
        {LOOK_ROWS.filter((row) => row !== STYLE).map((row) => (
          <LookChoices key={row.key} row={row} look={look} labelId={`${idBase}-${row.key}`} />
        ))}
      </div>
      <div className="flex items-center">
        <button
          type="button"
          className={QUIET_BUTTON}
          data-focus-key="reset"
          aria-describedby={noteId}
          onClick={look.reset}
        >
          {RESET_LABEL}
        </button>
        <HelpTip id={noteId} name={RESET_LABEL} text={RESET_NOTE} />
      </div>
    </SettingsSection>
  );
}
