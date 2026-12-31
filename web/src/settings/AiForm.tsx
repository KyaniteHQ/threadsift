import { useCallback, useId } from "react";

import {
  ReadingLanguageSchema,
  languageName,
} from "../../../src/core/contract/reading-language.ts";
import type { ReadingLanguage } from "../../../src/core/contract/reading-language.ts";
import { useLatest } from "../base/use-latest.ts";
import { saveReadingLanguage } from "../data/ai-api.ts";
import type { AiView } from "../data/ai-api.ts";
import { NOTE_CLASS } from "../kit/form-class.ts";
import { SettingsActions, SettingsForm } from "../kit/SettingsForm.tsx";
import { aiButtons } from "./ai-buttons.ts";
import { AI_TEXT } from "./ai-text.ts";
import { AiFields } from "./AiFields.tsx";
import { ProviderNotes } from "./AiNotes.tsx";
import { AiOutcome } from "./AiOutcome.tsx";
import { SavedSelect } from "./SavedSelect.tsx";
import { useAiForm } from "./use-ai-form.ts";

const LANGUAGES = ReadingLanguageSchema.options.map((value) => ({
  value,
  label: languageName(value),
}));

const saveLanguage = (value: string) => saveReadingLanguage(ReadingLanguageSchema.parse(value));

export function AiForm({
  view,
  changed,
}: Readonly<{ view: AiView; changed: (value: AiView) => void }>) {
  const form = useAiForm(view, changed);
  const { fields, running, submit } = form;
  const busy = running !== null;
  const saveReasonId = useId();

  const latest = useLatest(view);

  const languageSaved = useCallback(
    ({ language }: Readonly<{ language: ReadingLanguage }>) => {
      changed({ ...latest.current, language });
    },
    [changed, latest],
  );

  return (
    <>
      <SettingsForm action="/api/settings/ai" busy={busy} submit={submit}>
        <AiFields fields={fields} busy={busy} />
        <ProviderNotes view={view} form={form} saveReasonId={saveReasonId} />
        <SettingsActions running={running} buttons={aiButtons(view, form, saveReasonId)} />
        <p className={NOTE_CLASS}>{AI_TEXT.saveDigests}</p>
      </SettingsForm>
      <AiOutcome outcome={form.outcome} />
      <SavedSelect
        name="language"
        text={AI_TEXT.language}
        value={view.language}
        options={LANGUAGES}
        save={saveLanguage}
        changed={languageSaved}
      />
    </>
  );
}
