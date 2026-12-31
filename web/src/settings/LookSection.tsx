import { useId } from "react";

import { LOOK_ROWS } from "../../../design/system/settings-table.ts";
import { RESET_LABEL, RESET_NOTE } from "../base/text.ts";
import { useShell } from "../frame/shell-context.ts";
import { PLAIN_BUTTON_CLASS } from "../kit/button-class.ts";
import { NOTE_CLASS } from "../kit/form-class.ts";
import { LookFields } from "../look/LookFields.tsx";
import { lookState } from "./setting-state.ts";
import { SettingsSection } from "./SettingsSection.tsx";

export function LookSection() {
  const { look } = useShell();
  const note = useId();

  return (
    <SettingsSection id="look" state={lookState(look.settings)}>
      <LookFields look={look} rows={LOOK_ROWS} wide />
      <div className="grid justify-items-start gap-2">
        <button
          type="button"
          className={PLAIN_BUTTON_CLASS}
          aria-describedby={note}
          onClick={look.reset}
        >
          {RESET_LABEL}
        </button>
        <p id={note} className={NOTE_CLASS}>
          {RESET_NOTE}
        </p>
      </div>
    </SettingsSection>
  );
}
