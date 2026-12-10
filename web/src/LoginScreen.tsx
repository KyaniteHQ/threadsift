import { useId } from "react";

import { LOGIN, OWNER_KEY } from "./access-text.ts";
import { AuthShell } from "./AuthShell.tsx";
import { CodeText } from "./CodeText.tsx";
import { InternalLink } from "./InternalLink.tsx";
import { OwnerKeyField, UsernameHint } from "./OwnerKeyField.tsx";
import { RESET_PATH } from "./routing.ts";
import { SwapButton } from "./SwapButton.tsx";
import { useFocusOnMount } from "./use-form.ts";
import { useLogin } from "./use-login.ts";

export function LoginScreen({
  signedIn,
  notice,
  needsOwnerKey,
}: Readonly<{
  signedIn: () => void;
  notice: string | undefined;
  needsOwnerKey: boolean;
}>) {
  const { key, visibility, resetRequired, busy, onSubmit } = useLogin(signedIn);
  const resetNote = useId();
  const needsKey = needsOwnerKey || resetRequired;
  useFocusOnMount(key.ref, !needsKey);

  return (
    <AuthShell>
      <div className="stack">
        <h1 className="auth-title">{LOGIN.heading}</h1>
        {notice === undefined ? null : <output>{notice}</output>}
        {needsKey ? (
          <p id={resetNote} className="fld-help" aria-live="polite" aria-atomic="true">
            <CodeText text={LOGIN.needsKey} />
          </p>
        ) : null}
        <form className="stack" method="post" onSubmit={onSubmit}>
          <UsernameHint />
          <OwnerKeyField
            field={key}
            label={OWNER_KEY.title}
            descriptionId={needsKey ? resetNote : undefined}
            shown={visibility.shown}
            toggle={visibility.toggle}
          />
          <SwapButton label={LOGIN.signIn} busyLabel={LOGIN.signingIn} busy={busy} />
        </form>
        <InternalLink className="btn btn-plain btn-flush" to={RESET_PATH}>
          {LOGIN.lost}
        </InternalLink>
      </div>
    </AuthShell>
  );
}
