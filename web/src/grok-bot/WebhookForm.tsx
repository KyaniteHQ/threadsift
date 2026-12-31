import type { GrokBotView } from "../../../src/core/contract/grok-bot-contract.ts";
import { SECRET_INPUT_MAX } from "../../../src/core/contract/secret-input.ts";
import { FormField } from "../kit/FormField.tsx";
import { KeyProblem } from "../kit/SettingParts.tsx";
import { SettingsActions, SettingsForm, SettingsResult } from "../kit/SettingsForm.tsx";
import { GROK_BOT_TEXT } from "./grok-bot-text.ts";
import { GROK_BOT_STATE_ID, keyProblem, useGrokBotForm } from "./use-grok-bot-form.ts";

const ADDRESS_KIND = {
  name: "webhookUrl",
  type: "url",
  autoComplete: "off",
  required: true,
  mono: true,
  placeholder: GROK_BOT_TEXT.addressPlaceholder,
} as const;

const KEY_KIND = {
  name: "key",
  type: "password",
  autoComplete: "off",
  maxLength: SECRET_INPUT_MAX,
} as const;

const KEY_REQUIRED_KIND = { ...KEY_KIND, required: true } as const;

const KEY_SAVED_KIND = { ...KEY_KIND, required: false } as const;

function keyHint({ key }: GrokBotView, keyRequired: boolean): string | undefined {
  if (key !== "saved") return undefined;

  return keyRequired ? GROK_BOT_TEXT.keyNewAddress : GROK_BOT_TEXT.keySaved;
}

export function WebhookForm({
  view,
  changed,
}: Readonly<{ view: GrokBotView; changed: (view: GrokBotView) => void }>) {
  const { address, key, keyRequired, ...form } = useGrokBotForm(view, changed);

  return (
    <>
      <SettingsForm
        action="/api/settings/grok-bot"
        busy={form.busy}
        submit={form.submit}
        noValidate
      >
        <FormField
          field={address}
          label={GROK_BOT_TEXT.addressLabel}
          kind={ADDRESS_KIND}
          help={GROK_BOT_TEXT.addressHelp}
        />
        <FormField
          field={key}
          label={GROK_BOT_TEXT.keyLabel}
          kind={keyRequired ? KEY_REQUIRED_KIND : KEY_SAVED_KIND}
          help={GROK_BOT_TEXT.keyHelp}
          hint={keyHint(view, keyRequired)}
        />
        <KeyProblem id={GROK_BOT_STATE_ID} text={keyProblem(view)} />
        <SettingsActions running={form.running} buttons={form.buttons} />
      </SettingsForm>
      <SettingsResult outcome={form.result} />
    </>
  );
}
