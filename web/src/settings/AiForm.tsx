import { useId } from "react";

import type { AiView } from "../data/ai-api.ts";
import { SettingsActions, SettingsForm } from "../kit/SettingsForm.tsx";
import { AI_RUNNING, aiButtons } from "./ai-buttons.ts";
import { AiFields } from "./AiFields.tsx";
import type { Saved } from "./AiFields.tsx";
import { ProviderNotes, replacesModelProvider } from "./AiNotes.tsx";
import { AiOutcome } from "./AiOutcome.tsx";
import { ConnectNotice } from "./ConnectControls.tsx";
import { useAiForm } from "./use-ai-form.ts";
import type { SavedKey } from "./use-ai-form.ts";
import { listIdOf } from "./use-model-list.ts";

function savedTargetOf({ settings }: AiView): string | null {
  if (settings === null) return null;

  return listIdOf(settings.provider, settings.family === "http" ? settings.baseUrl : "");
}

function savedOf({ publicOnly, connect }: AiView, savedKey: SavedKey): Saved {
  return { publicOnly, connect, savedKey };
}

export function AiForm({
  view,
  changed,
}: Readonly<{ view: AiView; changed: (value: AiView) => void }>) {
  const form = useAiForm(view, changed);
  const { fields, phase, submit } = form;
  const id = useId();
  const saveReasonId = `${id}-save`;
  const removesId = replacesModelProvider(view, form) ? `${id}-removes` : null;

  return (
    <>
      <ConnectNotice view={view} notice={form.notice} />
      <SettingsForm action="/api/settings/ai" busy={phase !== "idle"} submit={submit}>
        <AiFields
          fields={fields}
          savedTarget={savedTargetOf(view)}
          disabled={phase !== "idle"}
          saved={savedOf(view, form.savedKey)}
        />
        <ProviderNotes view={view} form={form} saveReasonId={saveReasonId} removesId={removesId} />
        <SettingsActions
          running={AI_RUNNING[phase]}
          buttons={aiButtons(view, form, { saveReasonId, removesId })}
        />
      </SettingsForm>
      <AiOutcome outcome={form.outcome} />
    </>
  );
}
