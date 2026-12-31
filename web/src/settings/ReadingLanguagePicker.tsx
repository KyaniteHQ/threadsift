import { useCallback } from "react";
import type { ChangeEvent } from "react";

import {
  ReadingLanguageSchema,
  languageName,
} from "../../../src/core/contract/reading-language.ts";
import type { ReadingLanguage } from "../../../src/core/contract/reading-language.ts";
import { saveReadingLanguage } from "../data/ai-api.ts";
import { Alert } from "../kit/Alert.tsx";
import { SETTING_FORM, SETTING_NOTE, SETTING_STATUS } from "../kit/SettingParts.tsx";
import { useSaveOnPick } from "../look/use-save-on-pick.ts";
import { AI_TEXT } from "./ai-text.ts";
import { AiSelect } from "./AiProviderFields.tsx";

const TEXT = AI_TEXT.language;

export function ReadingLanguagePicker({
  language,
  changed: picked,
}: Readonly<{ language: ReadingLanguage; changed: (language: ReadingLanguage) => void }>) {
  const changed = useCallback(
    (saved: Readonly<{ language: ReadingLanguage }>) => {
      picked(saved.language);
    },
    [picked],
  );
  const { busy, error, pick } = useSaveOnPick({
    save: saveReadingLanguage,
    changed,
    texts: TEXT,
  });

  const change = useCallback(
    ({ target }: ChangeEvent<HTMLSelectElement>) => {
      pick(ReadingLanguageSchema.parse(target.value));
    },
    [pick],
  );

  return (
    <div className={SETTING_FORM} aria-busy={busy}>
      <AiSelect name="language" label={TEXT.label} value={language} disabled={busy} change={change}>
        {ReadingLanguageSchema.options.map((option) => (
          <option key={option} value={option}>
            {languageName(option)}
          </option>
        ))}
      </AiSelect>
      <p className={SETTING_NOTE}>{TEXT.help}</p>
      <output className={SETTING_STATUS}>{busy ? TEXT.saving : null}</output>
      <Alert text={error} />
    </div>
  );
}
