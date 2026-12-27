import type { GrokBotView } from "../../../src/core/contract/grok-bot-contract.ts";
import { SECRET_INPUT_MAX } from "../../../src/core/contract/secret-input.ts";
import { useInSetting } from "../base/setting-context.ts";
import { FIELD_TEXT } from "../base/text.ts";
import type { FieldState } from "../base/use-form.ts";
import { FormField, isMixed, RequiredLegend } from "../kit/FormField.tsx";
import { KeyProblem } from "../kit/SettingParts.tsx";
import { GROK_BOT_TEXT, KEY_STATES } from "./grok-bot-text.ts";
import { GROK_BOT_STATE_ID, keyProblem } from "./use-grok-bot-form.ts";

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

const KEY_SAVED_KIND = { ...KEY_KIND, required: false, placeholder: FIELD_TEXT.saved } as const;

export function GrokBotFields({
  view,
  address,
  keyField,
  keyRequired,
}: Readonly<{
  view: GrokBotView;
  address: FieldState;
  keyField: FieldState;
  keyRequired: boolean;
}>) {
  const keyKind = keyRequired ? KEY_REQUIRED_KIND : KEY_SAVED_KIND;
  const inSetting = useInSetting();
  const marked = !inSetting && isMixed([ADDRESS_KIND, keyKind]);
  const addressChanged = view.key === "saved" && keyRequired;

  return (
    <>
      {marked ? <RequiredLegend /> : null}
      <FormField
        field={address}
        label={GROK_BOT_TEXT.addressLabel}
        kind={ADDRESS_KIND}
        marked={marked}
        help={GROK_BOT_TEXT.addressHelp}
      />
      <FormField
        field={keyField}
        label={GROK_BOT_TEXT.keyLabel}
        kind={keyKind}
        marked={marked}
        help={addressChanged ? GROK_BOT_TEXT.keyNewAddress : GROK_BOT_TEXT.keyHelp}
      />
      {inSetting ? (
        <KeyProblem id={GROK_BOT_STATE_ID} text={keyProblem(view)} />
      ) : (
        <p id={GROK_BOT_STATE_ID}>{KEY_STATES[view.key]}</p>
      )}
    </>
  );
}
