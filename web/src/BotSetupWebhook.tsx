import type { GrokBotView } from "../../src/core/contract/grok-bot-contract.ts";
import { GrokBotFields } from "./GrokBotSection.tsx";
import { SettingsActions, SettingsForm, SettingsResult } from "./SettingsForm.tsx";
import { useWebhookSave } from "./use-grok-bot-form.ts";
import { runningAction } from "./use-settings-action.ts";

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
