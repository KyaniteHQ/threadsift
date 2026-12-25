import type { GrokBotView } from "../../../src/core/contract/grok-bot-contract.ts";
import { GrokBotFields } from "../grok-bot/GrokBotFields.tsx";
import { useWebhookSave } from "../grok-bot/use-grok-bot-form.ts";
import { SettingsActions, SettingsForm, SettingsResult } from "../kit/SettingsForm.tsx";
import { runningAction } from "../kit/use-settings-action.ts";

export function BotSetupWebhook({
  view,
  changed,
}: Readonly<{ view: GrokBotView; changed: (view: GrokBotView) => void }>) {
  const form = useWebhookSave(view, changed);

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
        <SettingsActions running={runningAction(form.flow)} buttons={form.buttons} />
      </SettingsForm>
      <SettingsResult outcome={form.result} />
    </>
  );
}
