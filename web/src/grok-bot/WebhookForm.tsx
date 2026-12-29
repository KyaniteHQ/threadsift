import type { GrokBotView } from "../../../src/core/contract/grok-bot-contract.ts";
import { SettingsActions, SettingsForm, SettingsResult } from "../kit/SettingsForm.tsx";
import type { ActionButton, Outcome } from "../kit/use-settings-action.ts";
import { GrokBotFields } from "./GrokBotFields.tsx";
import type { Fields } from "./use-grok-bot-form.ts";

interface WebhookFormState<Action extends string> extends Fields {
  readonly keyRequired: boolean;
  readonly busy: boolean;
  readonly running: Action | null;
  readonly buttons: ReadonlyArray<ActionButton<Action>>;
  readonly result: Outcome | null;
  readonly submit: () => void;
}

export function WebhookForm<Action extends string>({
  view,
  form,
}: Readonly<{
  view: GrokBotView;
  form: WebhookFormState<Action>;
}>) {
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
    </>
  );
}
