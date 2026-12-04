import { PASSWORD } from "./access-text.ts";
import { SignOutAll } from "./AccessActions.tsx";
import { PasswordChangeForm } from "./PasswordChangeForm.tsx";
import { SettingsSection } from "./SettingsSection.tsx";

const PASSWORD_ID = "password";

export const PASSWORD_LINK = { id: PASSWORD_ID, title: PASSWORD.title };

export function PasswordSection() {
  return (
    <SettingsSection id={PASSWORD_ID} title={PASSWORD.title} intro={PASSWORD.note}>
      <PasswordChangeForm />
      <SignOutAll />
    </SettingsSection>
  );
}
