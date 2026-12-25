import type { ReactNode } from "react";

import { GROK_BOT_PROVIDER, isCliProvider } from "../../../src/core/contract/provider-families.ts";
import type { Provider } from "../../../src/core/contract/provider-families.ts";
import { settingPath } from "../base/address.ts";
import type { AiView } from "../data/ai-api.ts";
import { AI_TEXT, signedOutParts } from "../data/ai-text.ts";
import { InternalLink } from "../kit/InternalLink.tsx";
import { SETTING_LINK, SETTING_NOTE } from "../kit/SettingParts.tsx";
import { effortToSend } from "./model-levels.ts";
import { isSignedOut } from "./use-ai-form.ts";
import type { useAiForm } from "./use-ai-form.ts";

type Form = Readonly<ReturnType<typeof useAiForm>>;

function saveBlock(view: AiView, provider: Provider): ReactNode {
  if (!isCliProvider(provider) || !isSignedOut(view, provider)) return AI_TEXT["secret-missing"];

  const { before, command, after } = signedOutParts(provider);

  return (
    <>
      {before}
      <code>{command}</code>
      {after}
    </>
  );
}

export function ProviderNotes({
  view,
  form,
  saveReasonId,
  removesId,
}: Readonly<{
  view: AiView;
  form: Form;
  saveReasonId: string;
  removesId: string | null;
}>) {
  const { provider } = form.fields;
  const losesEffort = provider === "openrouter" && view.connect && effortToSend(form.fields) !== "";

  return (
    <>
      {form.saveReason === null ? null : (
        <p id={saveReasonId} className={SETTING_NOTE}>
          {saveBlock(view, provider)}
        </p>
      )}
      {provider === GROK_BOT_PROVIDER ? (
        <InternalLink className={SETTING_LINK} to={settingPath("grok-bot")}>
          {AI_TEXT.grokBotLink}
        </InternalLink>
      ) : null}
      {losesEffort ? <p className={SETTING_NOTE}>{AI_TEXT.connectEffortNote}</p> : null}
      {removesId === null ? null : (
        <p id={removesId} className={SETTING_NOTE}>
          {AI_TEXT.grokBotReplaces}
        </p>
      )}
    </>
  );
}

export function replacesModelProvider(view: AiView, form: Form): boolean {
  return (
    form.fields.provider === GROK_BOT_PROVIDER &&
    view.settings !== null &&
    view.settings.family !== "bot"
  );
}
