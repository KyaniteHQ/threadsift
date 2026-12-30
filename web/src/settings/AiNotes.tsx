import { GROK_BOT_PROVIDER } from "../../../src/core/contract/provider-families.ts";
import type { CliProvider } from "../../../src/core/contract/provider-families.ts";
import { settingPath } from "../base/address.ts";
import type { AiView } from "../data/ai-api.ts";
import { InternalLink } from "../kit/InternalLink.tsx";
import { SETTING_LINK, SETTING_NOTE } from "../kit/SettingParts.tsx";
import { AI_TEXT, signedOutParts } from "./ai-text.ts";
import type { useAiForm } from "./use-ai-form.ts";

function SignedOut({ provider }: Readonly<{ provider: CliProvider }>) {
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
}: Readonly<{ view: AiView; form: ReturnType<typeof useAiForm>; saveReasonId: string }>) {
  const { provider } = form.fields;

  const reason =
    form.saveReason === null ? null : (
      <p id={saveReasonId} className={SETTING_NOTE}>
        {provider === GROK_BOT_PROVIDER ? form.saveReason : <SignedOut provider={provider} />}
      </p>
    );

  if (provider !== GROK_BOT_PROVIDER) return reason;

  return (
    <>
      {reason}
      {view.providers.length === 1 && view.unavailable.length === 0 ? (
        <p className={SETTING_NOTE}>{AI_TEXT.onlyGrokBot}</p>
      ) : null}
      <InternalLink className={SETTING_LINK} to={settingPath("grok-bot")}>
        {AI_TEXT.grokBotLink}
      </InternalLink>
    </>
  );
}
