import { GROK_BOT_PROVIDER } from "../../../src/core/contract/ai-provider-contract.ts";
import type { CliProvider } from "../../../src/core/contract/ai-provider-contract.ts";
import { settingPath } from "../base/address.ts";
import type { AiView } from "../data/ai-api.ts";
import { FORM_LINK_CLASS } from "../kit/button-class.ts";
import { NOTE_CLASS, PROBLEM_CLASS } from "../kit/form-class.ts";
import { InternalLink } from "../kit/InternalLink.tsx";
import { AI_TEXT, signedOutParts } from "./ai-text.ts";
import type { useAiForm } from "./use-ai-form.ts";

function SignedOut({ provider }: Readonly<{ provider: CliProvider }>) {
  const { before, command, after } = signedOutParts(provider);

  return (
    <>
      {before}
      <code className="font-code">{command}</code>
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
      <p id={saveReasonId} className={PROBLEM_CLASS}>
        {provider === GROK_BOT_PROVIDER ? form.saveReason : <SignedOut provider={provider} />}
      </p>
    );

  if (provider !== GROK_BOT_PROVIDER) return reason;

  return (
    <>
      {reason}
      {view.providers.length === 1 && view.unavailable.length === 0 ? (
        <p className={NOTE_CLASS}>{AI_TEXT.onlyGrokBot}</p>
      ) : null}
      <InternalLink className={FORM_LINK_CLASS} to={settingPath("grok-bot")}>
        {AI_TEXT.grokBotLink}
      </InternalLink>
    </>
  );
}
