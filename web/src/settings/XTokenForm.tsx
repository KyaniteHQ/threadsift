import { X_API_TEXT as copy } from "../base/x-api-text.ts";
import { FormField } from "../kit/FormField.tsx";
import { KeyProblem } from "../kit/SettingParts.tsx";
import { SettingsActions, SettingsForm } from "../kit/SettingsForm.tsx";
import { SAVED_TOKEN, TOKEN } from "./token-kinds.ts";
import { useXTokenForm, X_TOKEN_PROBLEM_ID } from "./use-x-token-form.ts";
import type { XControls } from "./x-api-form.ts";
import { X_API_SETTINGS } from "./x-api.ts";

export function XTokenForm(props: Readonly<XControls>) {
  const { token, problem, save, buttons } = useXTokenForm(props);
  const { running, view } = props;
  return (
    <SettingsForm action={X_API_SETTINGS} busy={running !== null} submit={save}>
      <FormField
        field={token}
        label={copy.tokenLabel}
        kind={view.spend.token === "saved" ? SAVED_TOKEN : TOKEN}
      />
      <KeyProblem id={X_TOKEN_PROBLEM_ID} text={problem} />
      <SettingsActions running={running} buttons={buttons} />
    </SettingsForm>
  );
}
