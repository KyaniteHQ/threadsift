import type { GrokBotView } from "../../../src/core/contract/grok-bot-contract.ts";
import { runningAction } from "../kit/use-settings-action.ts";
import { GrokBotFields } from "../settings/GrokBotFields.tsx";
import { SettingsActions, SettingsForm, SettingsResult } from "../settings/SettingsForm.tsx";
import { useWebhookSave } from "../settings/use-grok-bot-form.ts";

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
