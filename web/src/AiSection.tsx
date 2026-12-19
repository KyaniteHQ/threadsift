import { useId } from "react";

import type { Digest } from "../../src/core/contract/digest-schema.ts";
import { GROK_BOT_PROVIDER, isCliProvider } from "../../src/core/contract/provider-families.ts";
import type { Provider } from "../../src/core/contract/provider-families.ts";
import type { AiView } from "./ai-api.ts";
import { AI_TEXT, CLI_TEXT, signedOutParts } from "./ai-text.ts";
import { AiFields } from "./AiFields.tsx";
import { ConnectNotes, ConnectNotice } from "./ConnectControls.tsx";
import { keyed } from "./keyed.ts";
import type { SectionSpec } from "./LoadedSection.tsx";
import { effortToSend } from "./model-levels.ts";
import { SettingsActions, SettingsForm, SettingsResult } from "./SettingsForm.tsx";
import { isSignedOut, useAiForm } from "./use-ai-form.ts";
import { listIdOf } from "./use-model-list.ts";
import type { ActionButton } from "./use-settings-action.ts";

type Form = Readonly<ReturnType<typeof useAiForm>>;

function DigestResult({ digest }: Readonly<{ digest: Readonly<Digest> }>) {
  return (
    <div className="ai-digest">
      <h3>{digest.title}</h3>
      <p className="ai-meta">{[digest.topic, ...digest.tags].join(" · ")}</p>
      <p>{digest.summary}</p>
      <ul>
        {keyed(digest.keyPoints).map(({ key, text }) => (
          <li key={key}>{text}</li>
        ))}
      </ul>
    </div>
  );
}

type AiAction = "save" | "verify" | "connect";

const RUNNING = {
  idle: null,
  saving: "save",
  verifying: "verify",
  waiting: "verify",
  connecting: "connect",
  leaving: "connect",
} as const satisfies Record<Form["phase"], AiAction | null>;

function verifyLine(view: AiView, form: Form, saveReasonId: string, ownId: string) {
  const reason = view.settings === null ? null : form.verifyReason;

  if (reason === null) return { id: undefined, text: null };

  if (reason === form.saveReason) return { id: saveReasonId, text: null };

  return { id: ownId, text: reason };
}

function aiButtons(
  view: AiView,
  form: Form,
  saveReasonId: string,
  costId: string,
  verifyReasonId: string | undefined,
): ReadonlyArray<ActionButton<AiAction>> {
  const buttons: ReadonlyArray<ActionButton<AiAction>> = [
    {
      action: "save",
      label: AI_TEXT.save,
      busyLabel: AI_TEXT.saving,
      blocked: form.saveReason !== null,
      reasonId: form.saveReason === null ? costId : `${costId} ${saveReasonId}`,
      secondary: false,
    },
    {
      action: "verify",
      label: AI_TEXT.verify,
      busyLabel:
        view.settings?.provider === GROK_BOT_PROVIDER ? AI_TEXT.verifyingBot : AI_TEXT.verifying,
      blocked: form.verifyReason !== null,
      hint: view.settings === null ? (form.verifyReason ?? undefined) : undefined,
      reasonId: verifyReasonId,
      onClick: form.verifyNow,
      secondary: true,
    },
  ];

  if (form.fields.provider !== "openrouter" || !view.connect) return buttons;

  return [
    ...buttons,
    {
      action: "connect",
      label: AI_TEXT.connect,
      busyLabel: AI_TEXT.connecting,
      blocked: view.key === "no-sealing-key",
      reasonId: view.key === "no-sealing-key" ? saveReasonId : undefined,
      onClick: form.connect,
      secondary: true,
    },
  ];
}

function noKeyNote(provider: Provider): string | null {
  if (provider === GROK_BOT_PROVIDER) return AI_TEXT.grokBotKey;

  return isCliProvider(provider) ? CLI_TEXT[provider].keyNotNeeded : null;
}

function AiOutcome({ outcome }: Readonly<{ outcome: Form["outcome"] }>) {
  return (
    <>
      <div className="ai-result">
        <SettingsResult outcome={outcome} />
      </div>
      {outcome?.kind === "ok" && outcome.digest !== undefined ? (
        <DigestResult digest={outcome.digest} />
      ) : null}
    </>
  );
}

function ProviderNotes({
  view,
  provider,
  saveBlocked,
  saveReasonId,
  effortChosen,
}: Readonly<{
  view: AiView;
  provider: Provider;
  saveBlocked: boolean;
  saveReasonId: string;
  effortChosen: boolean;
}>) {
  const signedOut =
    isCliProvider(provider) && isSignedOut(view, provider) ? signedOutParts(provider) : null;
  const note = noKeyNote(provider);

  return (
    <>
      {note === null ? null : <p>{note}</p>}
      {signedOut === null ? null : (
        <p id={saveReasonId} className="fld-help">
          {signedOut.before}
          <code>{signedOut.command}</code>
          {signedOut.after}
        </p>
      )}
      {saveBlocked && signedOut === null ? (
        <p id={saveReasonId} className="fld-help">
          {AI_TEXT["secret-missing"]}
        </p>
      ) : null}
      {provider === GROK_BOT_PROVIDER ? (
        <>
          <p className="fld-help">{AI_TEXT.grokBotHelp}</p>
          <p className="fld-help">
            <a className="fl-link" href="#grok-bot">
              {AI_TEXT.grokBotLink}
            </a>
          </p>
        </>
      ) : null}
      {provider === "openrouter" ? <ConnectNotes view={view} effortChosen={effortChosen} /> : null}
    </>
  );
}

function AiControls({
  view,
  form,
  saveReasonId,
}: Readonly<{ view: AiView; form: Form; saveReasonId: string }>) {
  const { fields, phase, savedKey } = form;
  const { settings } = view;

  return (
    <>
      <AiFields
        fields={fields}
        savedTarget={
          settings === null
            ? null
            : listIdOf(settings.provider, settings.family === "http" ? settings.baseUrl : "")
        }
        disabled={phase !== "idle"}
        publicOnly={view.publicOnly}
        savedKey={savedKey}
        keyAtSavedAddress={form.keyAtSavedAddress}
      />
      <ProviderNotes
        view={view}
        provider={fields.provider}
        saveBlocked={form.saveReason !== null}
        saveReasonId={saveReasonId}
        effortChosen={effortToSend(fields) !== ""}
      />
    </>
  );
}

function replacesModelProvider(view: AiView, form: Form): boolean {
  return (
    form.fields.provider === GROK_BOT_PROVIDER &&
    view.settings !== null &&
    view.settings.family !== "bot"
  );
}

function SaveNotes({ removesId, costId }: Readonly<{ removesId: string | null; costId: string }>) {
  return (
    <>
      {removesId === null ? null : (
        <p id={removesId} className="fld-help">
          {AI_TEXT.grokBotReplaces}
        </p>
      )}
      <p id={costId} className="fld-help">
        {AI_TEXT.saveDigests}
      </p>
    </>
  );
}

function AiForm({ view, changed }: Readonly<{ view: AiView; changed: (value: AiView) => void }>) {
  const form = useAiForm(view, changed);
  const { phase, submit } = form;
  const saveReasonId = useId();
  const costId = useId();
  const verifyId = useId();
  const ownRemovesId = useId();
  const verify = verifyLine(view, form, saveReasonId, verifyId);
  const removesId = replacesModelProvider(view, form) ? ownRemovesId : null;

  return (
    <>
      {view.settings === null ? (
        <div className="sec imp-notice">
          <p>{AI_TEXT.noProvider}</p>
        </div>
      ) : null}
      <SettingsForm action="/api/settings/ai" busy={phase !== "idle"} submit={submit}>
        <AiControls view={view} form={form} saveReasonId={saveReasonId} />
        <SaveNotes removesId={removesId} costId={costId} />
        <SettingsActions
          running={RUNNING[phase]}
          buttons={aiButtons(
            view,
            form,
            saveReasonId,
            removesId === null ? costId : `${removesId} ${costId}`,
            verify.id,
          )}
        />
        {verify.text === null ? null : (
          <p id={verifyId} className="fld-help">
            {verify.text}
          </p>
        )}
      </SettingsForm>
      <ConnectNotice view={view} notice={form.notice} />
      <AiOutcome outcome={form.outcome} />
    </>
  );
}

export const AI_SECTION: SectionSpec<AiView> = {
  id: "ai",
  title: AI_TEXT.title,
  intro: AI_TEXT.intro,
  loadFailed: AI_TEXT.loadFailed,
  Form: AiForm,
};
