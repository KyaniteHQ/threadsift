import { useCallback, useId } from "react";

import { useLatest } from "../base/use-latest.ts";
import type { AiView } from "../data/ai-api.ts";
import { SettingsActions, SettingsForm } from "../kit/SettingsForm.tsx";
import { aiButtons } from "./ai-buttons.ts";
import { AiFields } from "./AiFields.tsx";
import { ProviderNotes } from "./AiNotes.tsx";
import { AiOutcome } from "./AiOutcome.tsx";
import { ReadingLanguagePicker } from "./ReadingLanguagePicker.tsx";
import { useAiForm } from "./use-ai-form.ts";

export function AiForm({
  view,
  changed,
}: Readonly<{ view: AiView; changed: (value: AiView) => void }>) {
  const form = useAiForm(view, changed);
  const { fields, running, submit } = form;
  const busy = running !== null;
  const saveReasonId = useId();
  const latest = useLatest(view);
  const languageChanged = useCallback(
    ({ language }: Readonly<Pick<AiView, "language">>) => {
      changed({ ...latest.current, language });
    },
    [changed, latest],
  );

  return (
    <>
      <SettingsForm action="/api/settings/ai" busy={busy} submit={submit}>
        <AiFields fields={fields} disabled={busy} />
        <ProviderNotes view={view} form={form} saveReasonId={saveReasonId} />
        <SettingsActions running={running} buttons={aiButtons(view, form, saveReasonId)} />
      </SettingsForm>
      <AiOutcome outcome={form.outcome} />
      <ReadingLanguagePicker language={view.language} changed={languageChanged} />
    </>
  );
}
