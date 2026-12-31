import type { GrokBotView } from "../../../src/core/contract/grok-bot-contract.ts";
import { BOT_SETUP_PATH } from "../base/address.ts";
import type { Loaded } from "../base/loaded.ts";
import { grokBotException } from "../base/setting-exceptions.ts";
import { fetchGrokBotSettings } from "../grok-bot/grok-bot-api.ts";
import { GROK_BOT_TEXT } from "../grok-bot/grok-bot-text.ts";
import { useGrokBotForm } from "../grok-bot/use-grok-bot-form.ts";
import { WebhookForm } from "../grok-bot/WebhookForm.tsx";
import { InternalLink } from "../kit/InternalLink.tsx";
import { SETTING_LINK } from "../kit/SettingParts.tsx";
import { LoadedSection } from "./LoadedSection.tsx";

function GrokBotForm({
  view,
  changed,
}: Readonly<{ view: GrokBotView; changed: (view: GrokBotView) => void }>) {
  const form = useGrokBotForm(view, changed);

  return (
    <>
      <WebhookForm view={view} form={form} />
      <InternalLink className={SETTING_LINK} to={BOT_SETUP_PATH}>
        {GROK_BOT_TEXT.settingsLink}
      </InternalLink>
    </>
  );
}

export function GrokBotSection({
  initial,
  after,
}: Readonly<{ initial: Loaded<GrokBotView> | undefined; after: () => void }>) {
  return (
    <LoadedSection
      id="grok-bot"
      help={GROK_BOT_TEXT.help}
      loadFailed={GROK_BOT_TEXT.loadFailed}
      initial={initial}
      read={fetchGrokBotSettings}
      after={after}
      exception={grokBotException}
      Form={GrokBotForm}
    />
  );
}
