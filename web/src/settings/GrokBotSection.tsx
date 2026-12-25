import type { GrokBotView } from "../../../src/core/contract/grok-bot-contract.ts";
import { BOT_SETUP_PATH } from "../base/address.ts";
import type { Loaded } from "../base/loaded.ts";
import { grokBotException } from "../base/setting-exceptions.ts";
import { GROK_BOT_TEXT } from "../grok-bot/grok-bot-text.ts";
import { GrokBotFields } from "../grok-bot/GrokBotFields.tsx";
import { useGrokBotForm } from "../grok-bot/use-grok-bot-form.ts";
import { InternalLink } from "../kit/InternalLink.tsx";
import { SETTING_LINK } from "../kit/SettingParts.tsx";
import { SettingsActions, SettingsForm, SettingsResult } from "../kit/SettingsForm.tsx";
import { LoadedSection } from "./LoadedSection.tsx";

function GrokBotForm({
  view,
  changed,
}: Readonly<{ view: GrokBotView; changed: (view: GrokBotView) => void }>) {
  const form = useGrokBotForm(view, changed);

  return (
    <>
      <SettingsForm
        action="/api/settings/grok-bot"
        busy={form.busy}
        submit={form.submit}
        noValidate
      >
        <GrokBotFields
          view={view}
          address={form.address}
          keyField={form.key}
          keyRequired={form.keyRequired}
        />
        <SettingsActions running={form.running} buttons={form.buttons} />
      </SettingsForm>
      <SettingsResult outcome={form.result} />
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
      after={after}
      exception={grokBotException}
      Form={GrokBotForm}
    />
  );
}
