import type { GrokBotView } from "../../../src/core/contract/grok-bot-contract.ts";
import type { FieldState } from "../base/use-form.ts";
import { SettingsActions, SettingsForm, SettingsResult } from "../kit/SettingsForm.tsx";
import type { ActionButton, Outcome } from "../kit/use-settings-action.ts";
import { GrokBotFields } from "./GrokBotFields.tsx";

interface WebhookFormState<Action extends string> {
  readonly address: FieldState;
  readonly key: FieldState;
  readonly keyRequired: boolean;
  readonly busy: boolean;
  readonly buttons: ReadonlyArray<ActionButton<Action>>;
  readonly result: Outcome | null;
  readonly submit: () => void;
}

export function WebhookForm<Action extends string>({
  view,
  form,
  running,
}: Readonly<{
  view: GrokBotView;
  form: WebhookFormState<Action>;
  running: Action | null;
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
        <SettingsActions running={running} buttons={form.buttons} />
      </SettingsForm>
      <SettingsResult outcome={form.result} />
    </>
  );
}
