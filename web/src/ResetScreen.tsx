import { FIELDS, RESET, SETUP } from "./access-text.ts";
import { Alert } from "./Alert.tsx";
import { AuthShell } from "./AuthShell.tsx";
import { FormField } from "./FormField.tsx";
import { InternalLink } from "./InternalLink.tsx";
import { PasswordField, UsernameHint } from "./PasswordField.tsx";
import { ResetInstructions } from "./ResetInstructions.tsx";
import { LIBRARY_PATH } from "./routing.ts";
import { SwapButton } from "./SwapButton.tsx";
import { useReset } from "./use-reset.ts";

const CODE_INPUT = {
  name: "reset-code",
  type: "text",
  required: true,
  autoComplete: "one-time-code",
  mono: true,
} as const;

export function ResetScreen({ done }: Readonly<{ done: () => void }>) {
  const form = useReset(done);
  const { lock, visibility, alert, busy, onSubmit } = form;
  const { revokeBox, code, password, confirm } = form.fields;
  const { shown, toggle } = visibility;

  return (
    <AuthShell>
      <form className="stack" method="post" onSubmit={onSubmit}>
        <h1 className="auth-title">{RESET.heading}</h1>
        <ResetInstructions />
        <UsernameHint />
        <FormField field={code} label={RESET.codeLabel} kind={CODE_INPUT} />
        <PasswordField
          field={password}
          label={FIELDS.password}
          name="password"
          autoComplete="new-password"
          help={SETUP.passwordHelp}
          shown={shown}
          toggle={toggle}
        />
        <PasswordField
          field={confirm}
          label={FIELDS.confirmPassword}
          name="confirm-password"
          autoComplete="new-password"
          shown={shown}
        />
        <label className="tok-scope-name">
          <input type="checkbox" ref={revokeBox} disabled={busy} />
          {RESET.resetRevoke}
        </label>
        <Alert text={lock.message ?? alert} />
        <SwapButton
          label={RESET.button}
          busyLabel={RESET.resetting}
          busy={busy}
          blocked={lock.locked}
        />
        <InternalLink className="btn btn-plain btn-flush" to={LIBRARY_PATH}>
          {RESET.back}
        </InternalLink>
      </form>
    </AuthShell>
  );
}
