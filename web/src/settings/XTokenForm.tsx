import { SECRET_INPUT_MAX } from "../../../src/core/contract/secret-input.ts";
import { FIELD_TEXT } from "../base/text.ts";
import { X_API_TEXT as copy } from "../base/x-api-text.ts";
import { FormField } from "../kit/FormField.tsx";
import { KeyProblem } from "../kit/SettingParts.tsx";
import { SettingsActions, SettingsForm } from "../kit/SettingsForm.tsx";
import { useXTokenForm, X_TOKEN_PROBLEM_ID } from "./use-x-token-form.ts";
import type { XControls } from "./x-api-form.ts";
import { X_API_SETTINGS } from "./x-api.ts";

const TOKEN_KIND = {
  name: "token",
  type: "password",
  required: true,
  autoComplete: "off",
  maxLength: SECRET_INPUT_MAX,
} as const;

const SAVED_TOKEN_KIND = { ...TOKEN_KIND, placeholder: FIELD_TEXT.saved } as const;

export function XTokenForm(props: Readonly<XControls>) {
  const { token, problem, save, buttons } = useXTokenForm(props);
  const { running, view } = props;
  return (
    <SettingsForm action={X_API_SETTINGS} busy={running !== null} submit={save}>
      <FormField
        field={token}
        label={copy.tokenLabel}
        kind={view.spend.token === "saved" ? SAVED_TOKEN_KIND : TOKEN_KIND}
      />
      <KeyProblem id={X_TOKEN_PROBLEM_ID} text={problem} />
      <SettingsActions running={running} buttons={buttons} />
    </SettingsForm>
  );
}
